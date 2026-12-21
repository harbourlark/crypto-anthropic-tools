import {
  ALL_EXCHANGES,
  clearClientCache,
  createCryptoAnthropicTools,
  fetchCandles,
  fetchExchangeOrderBook,
  getPublicClient,
  placeLimitOrder,
  toStandardTools,
  type AnyCryptoAnthropicTool,
  type ExchangeId,
} from "../index.js";

// Zero-key live mainnet smoke run. No API keys are read and no orders are sent.
let failures = 0;
function check(label: string, ok: boolean, detail: string): void {
  if (!ok) failures++;
  console.log((ok ? "PASS " : "FAIL ") + label + " - " + detail);
}
function message(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}
async function checkRejects(label: string, fn: () => Promise<unknown>): Promise<void> {
  try {
    await fn();
    check(label, false, "expected rejection");
  } catch (err) {
    check(label, true, message(err));
  }
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Json = any;
async function call(tools: readonly AnyCryptoAnthropicTool[], name: string, input: Record<string, unknown>): Promise<Json> {
  const tool = tools.find((t) => t.name === name);
  if (!tool) throw new Error("Missing tool " + name);
  const raw = await tool.run(tool.parse(input) as never);
  return JSON.parse(typeof raw === "string" ? raw : JSON.stringify(raw));
}

const tools = createCryptoAnthropicTools();
const standard = toStandardTools(tools);
check("tools registered", standard.length === 6, standard.map((t) => t.name).join(", "));

// 1. Live mainnet checks across all 10 exchanges
const ticker = await call(tools, "get_crypto_ticker", { symbol: "BTC" });
for (const t of ticker.tickers) check("ticker " + t.exchange, t.midPrice > 0, t.market + " mid " + t.midPrice + " spread " + t.spreadBps + " bps");
for (const e of ticker.errors) check("ticker " + e.exchange, false, e.message);
console.log("get_crypto_ticker: " + ticker.tickers.length + "/" + ALL_EXCHANGES.length + " exchanges");

let candleOk = 0;
for (const exchange of ALL_EXCHANGES) {
  try {
    const res = await call(tools, "get_crypto_candles", { exchange, symbol: "BTC", interval: "1h", limit: 3 });
    const ok = res.candles.length > 0 && res.candles.every((c: { close: number }) => c.close > 0) && res.summary?.candleCount === res.candles.length;
    if (ok) candleOk++;
    check("candles " + exchange, ok, res.candles.length + " candles, last close " + res.candles.at(-1)?.close);
  } catch (err) {
    check("candles " + exchange, false, message(err));
  }
}
console.log("get_crypto_candles: " + candleOk + "/" + ALL_EXCHANGES.length + " exchanges");

for (const exchange of ["hyperliquid", "binance"] as const) {
  const book = await call(tools, "get_crypto_orderbook", { exchange, symbol: "ETH", depth: 5 });
  check("orderbook " + exchange, book.bids.length > 0 && book.asks.length > 0, book.market + " mid " + book.midPrice + " spread " + book.spreadBps + " bps");
}

const markets = await call(tools, "get_crypto_markets", { base: "BTC" });
check("markets BTC", markets.markets.length > 0, markets.markets.length + " primary markets: " + markets.markets.map((m: { exchange: string; symbol: string }) => m.exchange + ":" + m.symbol).join(", "));

const funding = await call(tools, "get_hyperliquid_funding", { coins: ["BTC", "ETH", "SOL"] });
for (const p of funding.perps) check("funding " + p.coin, p.markPrice > 0, "mark " + p.markPrice + " funding " + p.fundingRateAnnualisedPct + "% APR OI " + p.openInterest);

for (const exchange of ["hyperliquid", "binance"] as const) {
  const mid: number = ticker.tickers.find((t: { exchange: string }) => t.exchange === exchange)?.midPrice ?? 0;
  const order = await call(tools, "prepare_or_place_limit_order", { exchange, symbol: "BTC", side: "buy", size: 0.0002, price: Math.round(mid * 0.97) });
  check("limit order dry run " + exchange, order.dryRun === true, "notional " + order.notionalUsd + " USD, " + order.distanceFromMidBps + " bps from mid");
}

// 2. Client cache, deduplication, validation and guardrail checks
const hlA = getPublicClient("hyperliquid");
const hlB = getPublicClient("hyperliquid");
clearClientCache();
const hlC = getPublicClient("hyperliquid");
const hlBook = await call(tools, "get_crypto_orderbook", { exchange: "hyperliquid", symbol: "BTC", depth: 5 });
check("orderbook imbalance", typeof hlBook.imbalance?.imbalanceRatio === "number" && hlBook.imbalance.bidNotionalUsd > 0 && hlBook.imbalance.askNotionalUsd > 0, "ratio=" + hlBook.imbalance?.imbalanceRatio);
check("ticker summary", ticker.summary?.venueCount >= 8 && ticker.summary?.cheapestAsk?.price > 0 && ticker.summary?.richestBid?.price > 0, "venues=" + ticker.summary?.venueCount + " medianMid=" + ticker.summary?.medianMidPrice);
check("funding summary", funding.summary?.marketCount === funding.perps.length && funding.summary?.totalOpenInterestUsd > 0, "markets=" + funding.summary?.marketCount + " oiUsd=" + Math.round(funding.summary?.totalOpenInterestUsd ?? 0));

check("client cache reuse + clear", hlA === hlB && hlA !== hlC, "reuses cached instance and resets on clearClientCache()");

const dedupe = createCryptoAnthropicTools({ exchanges: ["hyperliquid", "hyperliquid", "binance"], includeOrderTool: false });
check("read-only toolset", dedupe.length === 5, dedupe.length + " tools without the order tool");
const dedupeRes = await call(dedupe, "get_crypto_ticker", { symbol: "BTC" });
check("exchange dedupe", dedupeRes.tickers.length === 2, "returned " + dedupeRes.tickers.length + " unique tickers");

await checkRejects("reject blank symbol", () => fetchExchangeOrderBook("hyperliquid", "   ", 5));
await checkRejects("reject unknown exchange", () => fetchExchangeOrderBook("unknown" as ExchangeId, "BTC", 5));
await checkRejects("reject invalid candle limit", () => fetchCandles({ exchange: "hyperliquid", symbol: "BTC", limit: 0 }));
await checkRejects("reject invalid timeoutMs", async () => createCryptoAnthropicTools({ timeoutMs: 0 }));
await checkRejects("reject missing credentials", () =>
  placeLimitOrder({ exchange: "binance", symbol: "BTC", side: "buy", size: 0.0002, price: Math.round((ticker.tickers[0]?.midPrice ?? 50_000) * 0.97), dryRun: false }),
);

const hlMid: number = ticker.tickers.find((t: { exchange: string }) => t.exchange === "hyperliquid")?.midPrice ?? 50_000;
await checkRejects("reject notional cap", () =>
  placeLimitOrder({ exchange: "hyperliquid", symbol: "BTC", side: "buy", size: 1, price: hlMid, dryRun: true }, { maxNotionalUsd: 100 }),
);
await checkRejects("reject distance guardrail", () =>
  placeLimitOrder({ exchange: "hyperliquid", symbol: "BTC", side: "buy", size: 0.0001, price: Math.round(hlMid * 0.5), dryRun: true }),
);

console.log(failures === 0 ? "ALL PASS" : failures + " FAILED");
if (failures > 0) process.exitCode = 1;
