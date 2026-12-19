'use strict';

const { nanoid } = require('nanoid');

class RecommendationsStore {
  constructor() { this._recs = new Map(); }

  add({ ticker, action, reasoning, confidence, source }) {
    const id = nanoid(10);
    const rec = {
      id,
      ticker: String(ticker).toUpperCase(),
      action: String(action).toUpperCase(),
      reasoning: reasoning || '',
      confidence: confidence ?? null,
      source: source || 'portfolioai',
      status: 'NEW',
      createdAt: new Date().toISOString(),
    };
    this._recs.set(id, rec);
    return rec;
  }

  get(id) { return this._recs.get(id) || null; }
  list() { return [...this._recs.values()].sort((a, b) => b.createdAt.localeCompare(a.createdAt)); }

  markStatus(id, status) {
    const rec = this._recs.get(id);
    if (!rec) return null;
    rec.status = status;
    this._recs.set(id, rec);
    return rec;
  }

  clear() { this._recs.clear(); }
}

module.exports = { RecommendationsStore };
