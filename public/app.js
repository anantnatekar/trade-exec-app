'use strict';

const recsEl = document.getElementById('recs');
const ordersEl = document.getElementById('orders');
const bannerEl = document.getElementById('brokerage-banner');
let pendingConfirm = null;
let pendingConfirmOrder = null;
let pendingQuote = null;
let brokerageConnected = true;

const urlParams = new URLSearchParams(window.location.search);
let focusedRecId = urlParams.get('rec');
let showHistory = false;

async function loadAppInfo() {
  try {
    const res = await fetch('/api/app-info');
    const info = await res.json();
    document.getElementById('mode-badge').textContent = info.tradingDeskMode;
  } catch {}
}

async function loadBrokerageStatus() {
  try {
    const res = await fetch('/api/robinhood/status');
    const status = await res.json();
    if (status.mode !== 'robinhood') { brokerageConnected = true; bannerEl.innerHTML = ''; return; }
    brokerageConnected = status.connected;
    bannerEl.innerHTML = status.connected
      ? `<div class="banner ok">&#x2713; Connected to Robinhood. Orders will be submitted for real.</div>`
      : `<div class="banner warn">No brokerage connected. <a href="/settings.html" class="link">Connect Robinhood in Settings</a> before placing an order.</div>`;
  } catch {}
}

async function loadRecs() {
  const res = await fetch('/api/recommendations');
  const recs = await res.json();
  recsEl.innerHTML = '';

  if (focusedRecId) {
    const match = recs.find((r) => r.id === focusedRecId);
    if (match) {
      const banner = document.createElement('div');
      banner.className = 'empty';
      banner.style.marginBottom = '10px';
      banner.innerHTML = `Showing this recommendation only. <a href="#" id="show-all-link" class="link">Show all recommendations</a>`;
      recsEl.appendChild(banner);
      document.getElementById('show-all-link').addEventListener('click', (e) => {
        e.preventDefault(); focusedRecId = null; history.replaceState(null, '', window.location.pathname); loadRecs();
      });
      recsEl.appendChild(renderRec(match));
      return;
    }
    focusedRecId = null;
  }

  const visible = showHistory ? recs : recs.filter((r) => r.status === 'NEW');
  if (visible.length === 0) {
    recsEl.innerHTML = `<p class="empty">${
      recs.length === 0 ? 'No recommendations yet. POST one to /api/recommendations to see it here.'
        : 'No new recommendations. <a href="#" id="show-all-link-empty" class="link">Show history</a>'
    }</p>`;
    const link = document.getElementById('show-all-link-empty');
    if (link) link.addEventListener('click', (e) => { e.preventDefault(); showHistory = true; loadRecs(); });
    return;
  }
  for (const rec of visible) recsEl.appendChild(renderRec(rec));
}

function renderRec(rec) {
  const div = document.createElement('div');
  div.className = 'card';
  const actioned = rec.status !== 'NEW';
  const showConfirm = pendingConfirm === rec.id;
  div.innerHTML = `
    <h3>${rec.ticker} <span class="badge ${rec.action}">${rec.action}</span>
      ${rec.confidence != null ? `<span style="font-size:12px;color:var(--text-muted);">${Math.round(rec.confidence * 100)}% confidence</span>` : ''}
    </h3>
    <div class="reasoning">${rec.reasoning || ''}</div>
    ${rec.action === 'HOLD' || actioned ? '' : renderActionRow(rec, showConfirm)}
    ${actioned ? `<div class="empty">Status: ${rec.status}</div>` : ''}
  `;
  if (!actioned && rec.action !== 'HOLD') wireActionRow(div, rec, showConfirm);
  return div;
}

function renderActionRow(rec, showConfirm) {
  if (showConfirm) {
    return `<div class="confirm-box" data-confirm-box>
      <div id="quote-panel"></div>
      <strong>Confirm this order?</strong>
      <div id="confirm-details" style="font-size:13px;margin:6px 0;"></div>
      ${!brokerageConnected ? '<div class="banner warn" style="margin:8px 0;">No brokerage connected \u2014 this will be rejected until you connect one in Settings.</div>' : ''}
      <div class="row">
        <button class="confirm" data-confirm>Confirm &amp; Submit</button>
        <button class="cancel" data-cancel>Cancel</button>
      </div>
    </div>`;
  }
  return `<div class="row">
    <select data-mode><option value="quantity">Shares</option><option value="notional">$ Amount</option></select>
    <input type="number" min="0" step="0.01" data-amount placeholder="e.g. 10" />
    <button class="primary" data-review>Review Order</button>
  </div>`;
}

function renderQuote(q) {
  if (!q) return '';
  const dir = q.change > 0 ? 'up' : q.change < 0 ? 'down' : '';
  const sign = q.change > 0 ? '+' : '';
  return `<div class="quote">
    <div><span class="label">Price</span><span class="value">$${q.price?.toFixed(2) ?? '\u2014'}</span></div>
    <div><span class="label">Change</span><span class="value ${dir}">${sign}${q.change?.toFixed(2) ?? '\u2014'} (${sign}${q.changePercent?.toFixed(2) ?? '\u2014'}%)</span></div>
    <div><span class="label">Day Range</span><span class="value">$${q.dayLow?.toFixed(2) ?? '\u2014'} - $${q.dayHigh?.toFixed(2) ?? '\u2014'}</span></div>
    <div><span class="label">52W Range</span><span class="value">$${q.fiftyTwoWeekLow?.toFixed(2) ?? '\u2014'} - $${q.fiftyTwoWeekHigh?.toFixed(2) ?? '\u2014'}</span></div>
    <div><span class="label">Volume</span><span class="value">${q.volume ? q.volume.toLocaleString() : '\u2014'}</span></div>
    <div><span class="label">Market</span><span class="value">${q.marketState ?? '\u2014'}</span></div>
  </div>`;
}

function wireActionRow(container, rec, showConfirm) {
  if (showConfirm) {
    const order = pendingConfirmOrder;
    container.querySelector('#confirm-details').textContent = `${rec.action} ${order.amount} ${order.mode === 'quantity' ? 'shares of' : '$ of'} ${rec.ticker}`;
    container.querySelector('#quote-panel').innerHTML = pendingQuote ? renderQuote(pendingQuote) : '<div class="empty">Loading market data&hellip;</div>';
    container.querySelector('[data-confirm]').addEventListener('click', () => submitOrder(rec, order));
    container.querySelector('[data-cancel]').addEventListener('click', () => { pendingConfirm = null; pendingQuote = null; loadRecs(); });
    return;
  }
  container.querySelector('[data-review]').addEventListener('click', async () => {
    const mode = container.querySelector('[data-mode]').value;
    const amount = Number(container.querySelector('[data-amount]').value);
    if (!amount || amount <= 0) { alert('Enter a quantity or dollar amount greater than 0.'); return; }
    pendingConfirm = rec.id; pendingConfirmOrder = { mode, amount }; pendingQuote = null;
    loadRecs();
    try {
      const res = await fetch(`/api/quote/${encodeURIComponent(rec.ticker)}`);
      pendingQuote = res.ok ? await res.json() : null;
    } catch { pendingQuote = null; }
    if (pendingConfirm === rec.id) loadRecs();
  });
}

async function submitOrder(rec, order) {
  const body = { recommendationId: rec.id, side: rec.action, confirmed: true };
  if (order.mode === 'quantity') body.quantity = order.amount; else body.notional = order.amount;
  const res = await fetch('/api/orders', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  if (!res.ok) { const err = await res.json().catch(() => ({})); alert(`Order failed: ${err.error || res.statusText}`); }
  pendingConfirm = null; pendingQuote = null;
  await loadRecs(); await loadOrders();
}

async function loadOrders() {
  const res = await fetch('/api/orders');
  const list = await res.json();
  ordersEl.innerHTML = list.length ? '' : '<p class="empty">No orders submitted yet.</p>';
  for (const o of list) {
    const row = document.createElement('div');
    row.className = 'order-row';
    const qty = o.quantity ? `${o.quantity} sh` : `$${o.notional}`;
    row.innerHTML = `<span>${o.side} ${o.ticker} &middot; ${qty}</span><span class="status ${o.status}">${o.status}</span>`;
    ordersEl.appendChild(row);
  }
}

document.getElementById('toggle-history').addEventListener('click', (e) => {
  e.preventDefault(); showHistory = !showHistory;
  e.target.textContent = showHistory ? 'Hide actioned/history' : 'Show actioned/history';
  loadRecs();
});

document.getElementById('clear-history').addEventListener('click', async () => {
  if (!confirm('Clear all recommendations from the queue? This does not affect past orders.')) return;
  await fetch('/api/recommendations', { method: 'DELETE' });
  await loadRecs();
});

const events = new EventSource('/events');
events.addEventListener('order-update', () => loadOrders());

loadAppInfo(); loadBrokerageStatus(); loadRecs(); loadOrders();
setInterval(loadRecs, 15000);
setInterval(loadBrokerageStatus, 20000);
