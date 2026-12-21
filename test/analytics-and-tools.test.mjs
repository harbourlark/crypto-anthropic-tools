import assert from "node:assert/strict";
import test from "node:test";
import {
  assertExchange,
  assertPositive,
  assertRange,
  assertSymbol,
  bookToTicker,
  clearClientCache,
  computeOrderBookImbalance,
  createCryptoAnthropicTools,
  getPublicClient,
  handleToolUseBlocks,
  normalizeBase,
  rankHyperliquidFundingExtremes,
  resolveExchanges,
  summariseCandleRange,
  summariseCrossExchangeSpread,
  toStandardTools,
  withTimeout,
} from "../dist/index.js";
import * as analyticsSubpath from "../dist/analytics.js";

test("analytics subpath exports match root re-exports", () => {
  assert.equal(analyticsSubpath.summariseCrossExchangeSpread, summariseCrossExchangeSpread);
  assert.equal(analyticsSubpath.computeOrderBookImbalance, computeOrderBookImbalance);
  assert.equal(analyticsSubpath.rankHyperliquidFundingExtremes, rankHyperliquidFundingExtremes);
  assert.equal(analyticsSubpath.summariseCandleRange, summariseCandleRange);
});

test("summariseCrossExchangeSpread handles empty and populated tickers", () => {
  const empty = summariseCrossExchangeSpread([]);
  assert.equal(empty.venueCount, 0);
  assert.equal(empty.cheapestAsk, null);
  assert.equal(empty.medianMidPrice, null);

  const summary = summariseCrossExchangeSpread([
    { exchange: "hyperliquid", market: "BTC", bestBid: 100000, bestAsk: 100010, midPrice: 100005, spreadBps: 1, latencyMs: 40 },
    { exchange: "binance", market: "BTCUSDT", bestBid: 100020, bestAsk: 100030, midPrice: 100025, spreadBps: 1, latencyMs: 85 },
    { exchange: "kraken", market: "XBTUSD", bestBid: 99990, bestAsk: 100005, midPrice: 99997.5, spreadBps: 1.5, latencyMs: 120 },
  ]);

  assert.equal(summary.venueCount, 3);
  assert.equal(summary.cheapestAsk?.exchange, "kraken");
  assert.equal(summary.richestBid?.exchange, "binance");
  assert.equal(summary.medianMidPrice, 100005);
  assert.equal(summary.fastestVenue?.exchange, "hyperliquid");
  assert.equal(summary.slowestVenue?.exchange, "kraken");
  assert.equal(summary.medianLatencyMs, 85);
  assert.ok(summary.crossExchangeSpreadBps !== null && summary.crossExchangeSpreadBps > 0);
});

test("computeOrderBookImbalance calculates notional depth, imbalance ratio and weighted mid", () => {
  const book = {
    exchange: "hyperliquid",
    market: "ETH",
    symbol: "ETH",
    bids: [
      { price: 3000, size: 10 },
      { price: 2999, size: 5 },
    ],
    asks: [
      { price: 3001, size: 2 },
      { price: 3002, size: 3 },
    ],
    latencyMs: 50,
    timestampMs: 1700000000000,
  };

  const imb = computeOrderBookImbalance(book, 2);
  assert.equal(imb.exchange, "hyperliquid");
  assert.equal(imb.levelsEvaluated, 2);
  assert.equal(imb.bidNotionalUsd, 44995);
  assert.equal(imb.askNotionalUsd, 15008);
  assert.ok(imb.imbalanceRatio > 0.49 && imb.imbalanceRatio < 0.51);
  assert.ok(imb.weightedMidPrice !== null && imb.weightedMidPrice > 3000 && imb.weightedMidPrice < 3001);
  assert.ok(imb.topSpreadBps !== null && imb.topSpreadBps > 0);
});

test("rankHyperliquidFundingExtremes separates positive and negative funding and aggregates OI", () => {
  const empty = rankHyperliquidFundingExtremes([]);
  assert.equal(empty.marketCount, 0);
  assert.equal(empty.averageAnnualisedPct, null);

  const summary = rankHyperliquidFundingExtremes(
    [
      { coin: "BTC", midPrice: 100000, markPrice: 100000, oraclePrice: 99990, fundingRate1h: 0.0001, fundingRateAnnualisedPct: 87.6, openInterest: 100, dayNotionalVolumeUsd: 500_000_000 },
      { coin: "ETH", midPrice: 3000, markPrice: 3000, oraclePrice: 3001, fundingRate1h: -0.00005, fundingRateAnnualisedPct: -43.8, openInterest: 1000, dayNotionalVolumeUsd: 200_000_000 },
      { coin: "SOL", midPrice: 200, markPrice: 200, oraclePrice: 199.9, fundingRate1h: 0.00002, fundingRateAnnualisedPct: 17.52, openInterest: 5000, dayNotionalVolumeUsd: 100_000_000 },
    ],
    2,
  );

  assert.equal(summary.marketCount, 3);
  assert.equal(summary.totalOpenInterestUsd, 14_000_000);
  assert.equal(summary.totalDayNotionalVolumeUsd, 800_000_000);
  assert.equal(summary.topPositiveFunding[0]?.coin, "BTC");
  assert.equal(summary.topPositiveFunding[1]?.coin, "SOL");
  assert.equal(summary.topNegativeFunding.length, 1);
  assert.equal(summary.topNegativeFunding[0]?.coin, "ETH");
});

test("summariseCandleRange orders candles by timestamp and computes return and typical price", () => {
  const empty = summariseCandleRange([]);
  assert.equal(empty.candleCount, 0);
  assert.equal(empty.returnPct, null);

  const summary = summariseCandleRange([
    { exchange: "binance", symbol: "BTCUSDT", interval: "1h", timestamp: 2000, isoTime: "2026-12-21T01:00:00.000Z", open: 105, high: 120, low: 104, close: 110, volume: 30 },
    { exchange: "binance", symbol: "BTCUSDT", interval: "1h", timestamp: 1000, isoTime: "2026-12-21T00:00:00.000Z", open: 100, high: 108, low: 95, close: 105, volume: 20 },
  ]);

  assert.equal(summary.candleCount, 2);
  assert.equal(summary.open, 100);
  assert.equal(summary.high, 120);
  assert.equal(summary.low, 95);
  assert.equal(summary.close, 110);
  assert.equal(summary.returnPct, 10);
  assert.equal(summary.totalVolume, 50);
  assert.equal(summary.typicalPrice, 108.333333);
});

test("validation helpers normalise, deduplicate and enforce bounds", async () => {
  assert.equal(assertSymbol(" btc-perp "), "BTC");
  assert.equal(normalizeBase("BTCUSDT"), "BTC");
  assert.equal(normalizeBase("ETH-PERP"), "ETH");
  assert.throws(() => assertSymbol("   "));
  assert.equal(assertExchange("hyperliquid"), "hyperliquid");
  assert.throws(() => assertExchange("not-an-exchange"));
  assert.deepEqual(resolveExchanges(["hyperliquid", "binance", "hyperliquid"]), ["hyperliquid", "binance"]);
  assert.equal(assertRange(5, 1, 10, "depth"), 5);
  assert.throws(() => assertRange(0, 1, 10, "depth"));
  assert.equal(assertPositive(10, "timeoutMs"), 10);
  assert.throws(() => assertPositive(0, "timeoutMs"));

  await assert.rejects(
    () => withTimeout(new Promise((resolve) => setTimeout(resolve, 100)), 10, "slow-venue"),
    /timed out/,
  );
});

test("bookToTicker computes mid price and spread bps", () => {
  const ticker = bookToTicker({
    exchange: "okx",
    market: "BTC-USDT",
    symbol: "BTC",
    bids: [{ price: 99990, size: 1 }],
    asks: [{ price: 100010, size: 1 }],
    latencyMs: 32,
    timestampMs: 1700000000000,
  });
  assert.equal(ticker.midPrice, 100000);
  assert.equal(ticker.spreadBps, 2);
});

test("createCryptoAnthropicTools, toStandardTools, handleToolUseBlocks and client cache", async () => {
  const all = createCryptoAnthropicTools();
  assert.equal(all.length, 6);

  const readOnly = createCryptoAnthropicTools({ includeOrderTool: false, exchanges: ["hyperliquid", "binance"] });
  assert.equal(readOnly.length, 5);

  const standard = toStandardTools(readOnly);
  assert.equal(standard.length, 5);
  assert.ok(standard.every((t) => typeof t.name === "string" && t.input_schema.type === "object"));

  const results = await handleToolUseBlocks(
    [{ type: "tool_use", id: "tu_unknown", name: "nonexistent_tool", input: {} }],
    readOnly,
  );
  assert.equal(results.length, 1);
  assert.equal(results[0]?.is_error, true);
  assert.match(String(results[0]?.content), /Unknown tool/);

  const a = getPublicClient("hyperliquid");
  const b = getPublicClient("hyperliquid");
  assert.equal(a, b);
  clearClientCache();
  const c = getPublicClient("hyperliquid");
  assert.notEqual(a, c);
});
