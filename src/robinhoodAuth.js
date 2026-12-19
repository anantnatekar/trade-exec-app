'use strict';

const crypto = require('crypto');

class RobinhoodAuthProvider {
  constructor({ redirectUrl, store }) {
    this._redirectUrl = redirectUrl;
    this._store = store;
    this.lastAuthorizationUrl = null;
  }

  get redirectUrl() { return this._redirectUrl; }

  get clientMetadata() {
    return {
      client_name: 'PortfolioAI Trade Execution',
      redirect_uris: [this._redirectUrl],
      grant_types: ['authorization_code', 'refresh_token'],
      response_types: ['code'],
      token_endpoint_auth_method: 'none',
    };
  }

  async clientInformation() { return this._store.get('clientInformation'); }
  async saveClientInformation(info) { this._store.set('clientInformation', info); }
  async tokens() { return this._store.get('tokens'); }
  async saveTokens(tokens) { this._store.set('tokens', tokens); }

  async state() {
    const s = crypto.randomBytes(16).toString('hex');
    this._store.set('pendingState', s);
    return s;
  }

  redirectToAuthorization(url) {
    this.lastAuthorizationUrl = url.toString();
  }

  async saveCodeVerifier(verifier) { this._store.set('pendingVerifier', verifier); }
  async codeVerifier() {
    const v = this._store.get('pendingVerifier');
    if (!v) throw new Error('No pending PKCE code verifier — did the connect flow start in this session?');
    return v;
  }

  async invalidateCredentials(scope) {
    if (scope === 'all' || scope === 'tokens') this._store.delete('tokens');
    if (scope === 'all' || scope === 'client') this._store.delete('clientInformation');
    if (scope === 'all' || scope === 'verifier') {
      this._store.delete('pendingVerifier');
      this._store.delete('pendingState');
    }
    if (scope === 'all' || scope === 'discovery') this._store.delete('discoveryState');
  }

  async saveDiscoveryState(state) { this._store.set('discoveryState', state); }
  async discoveryState() { return this._store.get('discoveryState'); }

  get pendingState() { return this._store.get('pendingState'); }
  isConnected() { return Boolean(this._store.get('tokens')); }
  disconnect() { this._store.clear(); }
}

module.exports = { RobinhoodAuthProvider };
