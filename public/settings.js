'use strict';

const brokerageCard = document.getElementById('brokerage-card');
const queryBanner = document.getElementById('query-banner');

async function loadAppInfo() {
  try {
    const res = await fetch('/api/app-info');
    const info = await res.json();
    document.getElementById('mode-badge').textContent = info.tradingDeskMode;
  } catch {}
}

function showQueryBanners() {
  const params = new URLSearchParams(window.location.search);
  if (params.get('connected')) {
    queryBanner.innerHTML = `<div class="banner ok">&#x2713; Connected to Robinhood successfully.</div>`;
  } else if (params.get('error')) {
    queryBanner.innerHTML = `<div class="banner error">Connection failed: ${escapeHtml(params.get('error'))}</div>`;
  }
  if (params.toString()) history.replaceState(null, '', window.location.pathname);
}

function escapeHtml(s) {
  const div = document.createElement('div');
  div.textContent = s;
  return div.innerHTML;
}

async function loadBrokerageCard() {
  const res = await fetch('/api/robinhood/status');
  const status = await res.json();

  if (status.mode !== 'robinhood') {
    brokerageCard.innerHTML = `
      <h3>Not enabled</h3>
      <div class="reasoning">
        Currently running in <strong>${status.mode}</strong> mode. To connect a real brokerage,
        set <code>TRADING_DESK_MODE=robinhood</code> (and the other <code>ROBINHOOD_*</code> /
        <code>APP_BASE_URL</code> / <code>TOKEN_ENCRYPTION_KEY</code> variables \u2014 see .env.example)
        and restart the app.
      </div>`;
    return;
  }

  if (status.connected) {
    brokerageCard.innerHTML = `
      <h3>Robinhood &nbsp;<span class="badge BUY">Connected</span></h3>
      <div class="reasoning">Orders placed from the Trade page will be submitted for real once order execution is wired up (see README).</div>
      <div class="row">
        <button class="cancel" id="discover-tools">Discover available tools</button>
        <button class="danger" id="disconnect-robinhood">Disconnect</button>
      </div>
      <div id="tools-output"></div>
    `;
    document.getElementById('disconnect-robinhood').addEventListener('click', async () => {
      if (!confirm('Disconnect Robinhood? You can reconnect any time.')) return;
      await fetch('/api/robinhood/disconnect', { method: 'POST' });
      loadBrokerageCard();
    });
    document.getElementById('discover-tools').addEventListener('click', async (e) => {
      e.target.disabled = true; e.target.textContent = 'Discovering\u2026';
      const out = document.getElementById('tools-output');
      try {
        const r = await fetch('/api/robinhood/tools');
        const data = await r.json();
        if (!r.ok) throw new Error(data.error || 'Failed to discover tools');
        out.innerHTML = `<p class="sub" style="margin-top:12px;">Raw tools Robinhood's MCP server exposes \u2014 use these exact names/schemas to wire up real order submission in src/robinhoodClient.js.</p><pre class="tool-list">${escapeHtml(JSON.stringify(data.tools, null, 2))}</pre>`;
      } catch (err) {
        out.innerHTML = `<div class="banner error" style="margin-top:12px;">${escapeHtml(err.message)}</div>`;
      } finally {
        e.target.disabled = false; e.target.textContent = 'Discover available tools';
      }
    });
    return;
  }

  brokerageCard.innerHTML = `
    <h3>Robinhood &nbsp;<span class="badge HOLD">Not connected</span></h3>
    <div class="reasoning">
      Connects via Robinhood's own Agentic Trading MCP server. You'll be asked to
      authorize on Robinhood's site, and \u2014 the first time \u2014 to open a dedicated
      Robinhood MCP account, which your agent can only trade using funds you
      deposit into it.
    </div>
    <button class="primary" id="connect-robinhood">Connect Robinhood</button>
  `;
  document.getElementById('connect-robinhood').addEventListener('click', () => {
    window.location.href = '/auth/robinhood/connect';
  });
}

loadAppInfo();
showQueryBanners();
loadBrokerageCard();
