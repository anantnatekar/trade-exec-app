'use strict';

const { Client } = require('@modelcontextprotocol/sdk/client/index.js');
const { StreamableHTTPClientTransport } = require('@modelcontextprotocol/sdk/client/streamableHttp.js');
const { SecureStore } = require('./secureStore');
const { RobinhoodAuthProvider } = require('./robinhoodAuth');

const CLIENT_INFO = { name: 'portfolioai-trade-exec', version: '2.0.0' };

class RobinhoodTradingDeskClient {
  constructor(env = process.env) {
    this.mcpUrl = env.ROBINHOOD_MCP_URL || 'https://agent.robinhood.com/mcp/trading';
    const base = (env.APP_BASE_URL || 'http://localhost:3000').replace(/\/$/, '');
    this.redirectUrl = `${base}/auth/robinhood/callback`;
    this.store = new SecureStore(env);
    this.authProvider = new RobinhoodAuthProvider({ redirectUrl: this.redirectUrl, store: this.store });
    this._client = null;
  }

  isConnected() { return this.authProvider.isConnected(); }
  disconnect() { this.authProvider.disconnect(); this._client = null; }

  _newTransport() {
    return new StreamableHTTPClientTransport(new URL(this.mcpUrl), { authProvider: this.authProvider });
  }

  async beginConnect() {
    const transport = this._newTransport();
    const client = new Client(CLIENT_INFO);
    try {
      await client.connect(transport);
      this._client = client;
      return { alreadyConnected: true };
    } catch (err) {
      if (this.authProvider.lastAuthorizationUrl) {
        return { authorizationUrl: this.authProvider.lastAuthorizationUrl };
      }
      throw err;
    }
  }

  async finishConnect(authorizationCode) {
    const transport = this._newTransport();
    await transport.finishAuth(authorizationCode);
    const client = new Client(CLIENT_INFO);
    await client.connect(transport);
    this._client = client;
  }

  async _getClient() {
    if (this._client) return this._client;
    if (!this.isConnected()) throw new Error('Not connected to Robinhood. Visit Settings to connect.');
    const transport = this._newTransport();
    const client = new Client(CLIENT_INFO);
    await client.connect(transport);
    this._client = client;
    return client;
  }

  async discoverTools() {
    const client = await this._getClient();
    const result = await client.listTools();
    return result.tools;
  }

  async submitOrder(_order) {
    if (!this.isConnected()) {
      return {
        deskOrderId: null,
        status: 'REJECTED',
        reason: 'Not connected to Robinhood. Visit Settings to connect your brokerage first.',
      };
    }
    throw new Error(
      'RobinhoodTradingDeskClient.submitOrder is not wired to a real tool call yet. ' +
      'Go to Settings -> Robinhood -> Discover Tools, confirm the exact tool name and ' +
      'input schema Robinhood exposes, then implement the mapping in src/robinhoodClient.js.'
    );
  }

  async getOrderStatus(_deskOrderId) {
    throw new Error('Not implemented yet -- see submitOrder() in src/robinhoodClient.js.');
  }
}

module.exports = { RobinhoodTradingDeskClient };
