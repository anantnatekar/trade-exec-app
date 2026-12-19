'use strict';

async function getQuote(ticker) {
  try {
    const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(ticker)}?interval=1d&range=1y`;
    const res = await fetch(url, {
      headers: { 'User-Agent': 'Mozilla/5.0 (trade-exec-app market data lookup)' },
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) return null;
    const data = await res.json();
    const result = data?.chart?.result?.[0];
    const meta = result?.meta;
    if (!meta) return null;
    const price = meta.regularMarketPrice;
    const prevClose = meta.chartPreviousClose ?? meta.previousClose;
    const change = price != null && prevClose != null ? price - prevClose : null;
    const changePercent = change != null && prevClose ? (change / prevClose) * 100 : null;
    return {
      ticker: ticker.toUpperCase(), price, change, changePercent,
      dayHigh: meta.regularMarketDayHigh, dayLow: meta.regularMarketDayLow,
      volume: meta.regularMarketVolume,
      fiftyTwoWeekHigh: meta.fiftyTwoWeekHigh, fiftyTwoWeekLow: meta.fiftyTwoWeekLow,
      currency: meta.currency, marketState: meta.marketState,
      asOf: new Date().toISOString(),
    };
  } catch (err) {
    console.warn(`[marketData] quote lookup failed for ${ticker}:`, err.message);
    return null;
  }
}

module.exports = { getQuote };
