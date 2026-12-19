'use strict';

require('dotenv').config();
const path = require('path');
const crypto = require('crypto');
const express = require('express');

const { createTradingDeskClient } = require('./tradingDeskClient');
const { OrderStore } = require('./orderStore');
const { RecommendationsStore } = require('./recommendationsStore');
const { Notifier } = require('./notifier');
const { getQuote } = require('./marketData');

const app = express();
app.use(express.json());
app.use(express.static(path.join(__dirname, '..', 'public')));

const DESK_MODE = (process.env.TRADING_DESK_MODE || 'mock').toLowerCase();
const tradingDesk = createTradingDeskClient();
const orders = new OrderStore();
const recommendations = new RecommendationsStore();
const notifier = new Notifier();

const PORT = process.env.PORT || 3000;
const VALID_SIDES = new Set(['BUY', 'SELL']);

app.get('/api/app-info', (_req, res) => {
  res.json({ name: 'PortfolioAI Trade Execution', builtBy: 'Anant Natekar', tradingDeskMode: DESK_MODE });
});

app.post('/api/recommendations', (req, res) => {
  const { ticker, action, reasoning, confidence, source } = req.body || {};
  if (!ticker || !action || !['BUY', 'SELL', 'HOLD'].includes(String(action).toUpperCase())) {
    return res.status(400).json({ error: 'ticker and action (BUY|SELL|HOLD) are required' });
  }
  const rec = recommendations.add({ ticker, action, reasoning, confidence, source });
  res.status(201).json(rec);
});

app.get('/api/recommendations', (_req, res) => { res.json(recommendations.list()); });

app.delete('/api/recommendations', (_req, res) => { recommendations.clear(); res.status(204).end(); });

app.get('/api/quote/:ticker', async (req, res) => {
  const quote = await getQuote(req.params.ticker);
  if (!quote) return res.status(404).json({ error: 'Quote unavailable' });
  res.json(quote);
});

app.post('/api/orders', async (req, res) => {
  const { recommendationId, side, quantity, notional, confirmed } = req.body || {};

  if (!confirmed) return res.status(400).json({ error: 'Order must be explicitly confirmed by the user before submission.' });
  if (!VALID_SIDES.has(side)) return res.status(400).json({ error: "side must be 'BUY' or 'SELL'" });
  if (DESK_MODE === 'robinhood' && typeof tradingDesk.isConnected === 'function' && !tradingDesk.isConnected()) {
    return res.status(409).json({ error: 'No brokerage connected. Visit Settings to connect Robinhood before placing an order.' });
  }

  const hasQty = quantity !== undefined && quantity !== null && quantity !== '';
  const hasNotional = notional !== undefined && notional !== null && notional !== '';
  if (hasQty === hasNotional) return res.status(400).json({ error: 'Provide exactly one of quantity or notional ($).' });
  if (hasQty && Number(quantity) <= 0) return res.status(400).json({ error: 'quantity must be greater than 0.' });
  if (hasNotional && Number(notional) <= 0) return res.status(400).json({ error: 'notional must be greater than 0.' });

  const rec = recommendationId ? recommendations.get(recommendationId) : null;
  const ticker = rec ? rec.ticker : req.body.ticker;
  if (!ticker) return res.status(400).json({ error: 'ticker (directly, or via recommendationId) is required' });

  const clientOrderId = crypto.randomUUID();
  const orderRecord = {
    clientOrderId, recommendationId: rec ? rec.id : null, ticker: String(ticker).toUpperCase(), side,
    quantity: hasQty ? Number(quantity) : undefined, notional: hasNotional ? Number(notional) : undefined,
    status: 'SUBMITTING', createdAt: new Date().toISOString(),
  };
  orders.create(orderRecord);

  try {
    const result = await tradingDesk.submitOrder({
      clientOrderId, ticker: orderRecord.ticker, side, quantity: orderRecord.quantity, notional: orderRecord.notional,
    });
    const updated = orders.update(clientOrderId, {
      deskOrderId: result.deskOrderId,
      status: result.status === 'REJECTED' ? 'REJECTED' : 'PENDING',
      reason: result.reason,
    });
    if (rec) recommendations.markStatus(rec.id, 'ACTIONED');
    await notifier.notifyOrderUpdate(updated);
    if (updated.status === 'PENDING') pollUntilTerminal(clientOrderId);
    res.status(202).json(updated);
  } catch (err) {
    const updated = orders.update(clientOrderId, { status: 'REJECTED', reason: err.message });
    await notifier.notifyOrderUpdate(updated);
    res.status(502).json({ error: 'Trading desk submission failed', details: err.message, order: updated });
  }
});

app.get('/api/orders', (_req, res) => { res.json(orders.list()); });

const TERMINAL_STATUSES = new Set(['FILLED', 'PARTIALLY_FILLED', 'REJECTED', 'CANCELLED']);

function pollUntilTerminal(clientOrderId, attempt = 0) {
  const MAX_ATTEMPTS = 60;
  setTimeout(async () => {
    const order = orders.get(clientOrderId);
    if (!order || TERMINAL_STATUSES.has(order.status)) return;
    try {
      const statusResult = await tradingDesk.getOrderStatus(order.deskOrderId);
      if (statusResult.status !== order.status) {
        const updated = orders.update(clientOrderId, statusResult);
        await notifier.notifyOrderUpdate(updated);
      }
      if (!TERMINAL_STATUSES.has(statusResult.status) && attempt < MAX_ATTEMPTS) pollUntilTerminal(clientOrderId, attempt + 1);
    } catch (err) {
      console.error(`[poll] status check failed for ${clientOrderId}:`, err.message);
      if (attempt < MAX_ATTEMPTS) pollUntilTerminal(clientOrderId, attempt + 1);
    }
  }, 5000);
}

app.get('/events', (req, res) => {
  res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
  res.write('\n');
  notifier.addSseClient(res);
});

app.get('/api/robinhood/status', (_req, res) => {
  if (DESK_MODE !== 'robinhood') return res.json({ mode: DESK_MODE, connected: false, note: 'Set TRADING_DESK_MODE=robinhood to enable this.' });
  res.json({ mode: DESK_MODE, connected: tradingDesk.isConnected() });
});

app.get('/auth/robinhood/connect', async (_req, res) => {
  if (DESK_MODE !== 'robinhood') return res.status(400).send('Set TRADING_DESK_MODE=robinhood in your environment first.');
  try {
    const result = await tradingDesk.beginConnect();
    if (result.alreadyConnected) return res.redirect('/settings.html?connected=1');
    if (result.authorizationUrl) return res.redirect(result.authorizationUrl);
    res.status(500).send('Could not start the Robinhood connection (no authorization URL produced).');
  } catch (err) {
    console.error('[robinhood connect] failed:', err);
    res.status(500).send(`Could not start the Robinhood connection: ${err.message}`);
  }
});

app.get('/auth/robinhood/callback', async (req, res) => {
  const { code, state, error, error_description } = req.query;
  if (error) return res.redirect(`/settings.html?error=${encodeURIComponent(error_description || error)}`);
  if (!code) return res.status(400).send('Missing authorization code.');

  const expectedState = tradingDesk.authProvider.pendingState;
  if (!state || !expectedState || state !== expectedState) {
    return res.status(400).send('State mismatch -- this authorization attempt could not be verified. Please try connecting again.');
  }
  try {
    await tradingDesk.finishConnect(code);
    res.redirect('/settings.html?connected=1');
  } catch (err) {
    console.error('[robinhood callback] failed:', err);
    res.redirect(`/settings.html?error=${encodeURIComponent(err.message)}`);
  }
});

app.post('/api/robinhood/disconnect', (_req, res) => {
  if (DESK_MODE === 'robinhood') tradingDesk.disconnect();
  res.status(204).end();
});

app.get('/api/robinhood/tools', async (_req, res) => {
  if (DESK_MODE !== 'robinhood') return res.status(400).json({ error: 'Set TRADING_DESK_MODE=robinhood first.' });
  if (!tradingDesk.isConnected()) return res.status(409).json({ error: 'Not connected yet.' });
  try {
    const tools = await tradingDesk.discoverTools();
    res.json({ tools });
  } catch (err) {
    res.status(502).json({ error: err.message });
  }
});

app.listen(PORT, () => {
  console.log(`portfolioai-trade-exec listening on http://localhost:${PORT}`);
  console.log(`Trading desk mode: ${DESK_MODE.toUpperCase()}`);
});
