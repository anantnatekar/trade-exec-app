'use strict';

class MockTradingDeskClient {
  constructor() { this._orders = new Map(); }

  async submitOrder(order) {
    const deskOrderId = `MOCK-${order.clientOrderId}`;
    if ((!order.quantity && !order.notional) || (order.quantity && order.notional)) {
      return { deskOrderId, status: 'REJECTED', reason: 'Specify exactly one of quantity or notional.' };
    }
    this._orders.set(deskOrderId, {
      status: 'PENDING', ticker: order.ticker, side: order.side,
      quantity: order.quantity, notional: order.notional, createdAt: Date.now(),
    });
    setTimeout(() => this._simulateFill(deskOrderId), 3000 + Math.floor(Math.random() * 4000));
    return { deskOrderId, status: 'ACCEPTED' };
  }

  _simulateFill(deskOrderId) {
    const o = this._orders.get(deskOrderId);
    if (!o) return;
    if (Math.random() < 0.05) {
      o.status = 'REJECTED';
      o.reason = 'Simulated desk rejection (e.g., insufficient buying power).';
    } else {
      o.status = 'FILLED';
      o.filledQuantity = o.quantity ?? Math.round((o.notional / this._simulatedPrice(o.ticker)) * 1000) / 1000;
      o.avgFillPrice = this._simulatedPrice(o.ticker);
    }
    this._orders.set(deskOrderId, o);
  }

  _simulatedPrice(ticker) {
    let hash = 0;
    for (const ch of ticker) hash = (hash * 31 + ch.charCodeAt(0)) % 10000;
    return Math.round((50 + (hash % 450)) * 100) / 100;
  }

  async getOrderStatus(deskOrderId) {
    const o = this._orders.get(deskOrderId);
    if (!o) return { status: 'REJECTED', reason: 'Unknown deskOrderId' };
    return { status: o.status, filledQuantity: o.filledQuantity, avgFillPrice: o.avgFillPrice, reason: o.reason };
  }
}

class LiveTradingDeskClient {
  constructor({ baseUrl, apiKey, accountId }) {
    if (!baseUrl || !apiKey || !accountId) {
      throw new Error('LiveTradingDeskClient requires TRADING_DESK_BASE_URL, TRADING_DESK_API_KEY, TRADING_DESK_ACCOUNT_ID.');
    }
    this.baseUrl = baseUrl; this.apiKey = apiKey; this.accountId = accountId;
  }

  async submitOrder(order) {
    const res = await fetch(`${this.baseUrl}/orders`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${this.apiKey}`, 'Idempotency-Key': order.clientOrderId },
      body: JSON.stringify({
        accountId: this.accountId, clientOrderId: order.clientOrderId, symbol: order.ticker,
        side: order.side, quantity: order.quantity, notional: order.notional, orderType: 'MARKET',
      }),
    });
    if (!res.ok) throw new Error(`Trading desk rejected the order (${res.status}): ${await res.text().catch(() => '')}`);
    const data = await res.json();
    return { deskOrderId: data.orderId, status: data.status };
  }

  async getOrderStatus(deskOrderId) {
    const res = await fetch(`${this.baseUrl}/orders/${deskOrderId}`, { headers: { Authorization: `Bearer ${this.apiKey}` } });
    if (!res.ok) throw new Error(`Failed to fetch order status (${res.status})`);
    const data = await res.json();
    return { status: data.status, filledQuantity: data.filledQuantity, avgFillPrice: data.avgFillPrice, reason: data.reason };
  }
}

function createTradingDeskClient(env = process.env) {
  const mode = (env.TRADING_DESK_MODE || 'mock').toLowerCase();
  if (mode === 'live') {
    return new LiveTradingDeskClient({ baseUrl: env.TRADING_DESK_BASE_URL, apiKey: env.TRADING_DESK_API_KEY, accountId: env.TRADING_DESK_ACCOUNT_ID });
  }
  if (mode === 'robinhood') {
    const { RobinhoodTradingDeskClient } = require('./robinhoodClient');
    return new RobinhoodTradingDeskClient(env);
  }
  return new MockTradingDeskClient();
}

module.exports = { createTradingDeskClient, MockTradingDeskClient, LiveTradingDeskClient };
