# PortfolioAI Trade Execution

Takes BUY/HOLD/SELL recommendations from [PortfolioAI](https://github.com/anantnatekar/portfolio),
lets a user pick a quantity or dollar amount, requires an explicit confirmation,
submits the order to a connected brokerage, and notifies the user when it's filled.

Built by **Anant Natekar**.

## Setup

```bash
npm install
cp .env.example .env
npm start
```

Open **http://localhost:3000**. `TRADING_DESK_MODE=mock` by default — nothing
contacts a real brokerage; orders "fill" on their own after a few seconds.

## Three trading desk modes

Set via `TRADING_DESK_MODE` in `.env`:

- **`mock`** (default) — safe simulation, no real money moves.
- **`live`** — a generic REST trading desk sketch in `src/tradingDeskClient.js` you fill in yourself.
- **`robinhood`** — real trades via Robinhood's own
  [Agentic Trading](https://robinhood.com/us/en/support/articles/agentic-trading-overview/)
  MCP server. See below before using this one.

## Connecting Robinhood

1. Set in `.env`:
   ```
   TRADING_DESK_MODE=robinhood
   ROBINHOOD_MCP_URL=https://agent.robinhood.com/mcp/trading
   APP_BASE_URL=http://localhost:3000   # or your Railway URL in production
   TOKEN_ENCRYPTION_KEY=<run: node -e "console.log(require('crypto').randomBytes(32).toString('hex'))">
   ```
2. Go to **Settings** in the app → **Connect Robinhood**. This redirects you to
   Robinhood's own authorization page (real OAuth 2.1 + PKCE + Dynamic Client
   Registration, handled by the official `@modelcontextprotocol/sdk` — nothing
   hand-rolled). The first time, Robinhood will prompt you to open a
   **dedicated Robinhood MCP account** — your agent can only trade using funds
   you deposit into that account, which is Robinhood's own built-in safety
   boundary. There is no sandbox/paper-trading mode on Robinhood's side as of
   this writing — "starting safe" means starting with a small real deposit.
3. Once connected, click **Discover available tools** on the Settings page.
   This calls Robinhood's MCP server's real `tools/list` and shows you the
   exact tool names and input schemas it exposes.

### Why order submission isn't wired up yet

`src/robinhoodClient.js`'s `submitOrder()` deliberately throws a clear error
instead of guessing at Robinhood's real order-placement tool. This app has
never seen Robinhood's actual exposed tools until a real authenticated
connection exists — guessing at the shape of a brokerage order call would be
reckless. Once you've run **Discover available tools** and can see the real
tool name and parameters, fill in the mapping at the bottom of
`src/robinhoodClient.js`:

```js
async submitOrder(order) {
  const client = await this._getClient();
  // Replace 'place_order' and the params below with what Discover Tools
  // actually showed you:
  const result = await client.callTool({ name: 'place_order', arguments: { ... } });
  // Map the real result shape to { deskOrderId, status }.
}
```

Test with a tiny order against the dedicated MCP account first.

## Everything else

- **Default view hides actioned recommendations** — old test tickers don't
  clutter the screen. "Show actioned/history" brings them back; "Clear
  history" wipes the queue (never touches `data/orders.json`, which is a
  permanent audit trail).
- **Deep-linking**: PortfolioAI's hand-off link is `/?rec=<id>`, showing just
  that one recommendation.
- **Market data**: clicking "Review Order" shows a live-ish quote (Yahoo
  Finance's public endpoint, best-effort — if it fails, the panel just
  doesn't show, never blocks the trade flow).
- **Confirmation is structural**: `POST /api/orders` rejects anything without
  `confirmed: true`, and (in robinhood mode) rejects anything if no brokerage
  is connected — both checked server-side, not just hidden in the UI.

## Project layout

```
src/
  server.js                 Express routes, including /auth/robinhood/*
  tradingDeskClient.js       mock / live / robinhood mode selector
  robinhoodClient.js         Robinhood MCP connection + (stubbed) order execution
  robinhoodAuth.js           OAuthClientProvider implementation for the MCP SDK
  secureStore.js             encrypted-at-rest storage for OAuth tokens
  orderStore.js              JSON-file order persistence + audit trail
  recommendationsStore.js    in-memory recommendation queue
  marketData.js              Yahoo Finance quote lookup for the confirm screen
  notifier.js                SSE push + optional email on order completion
public/
  index.html, app.js         Trade page
  settings.html, settings.js Brokerage connection + about
  styles.css                 shared styling
scripts/
  ingest-from-excel.js       optional PortfolioAI export -> API bridge
```
