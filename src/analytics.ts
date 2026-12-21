import type {
  Candle,
  ExchangeId,
  ExchangeTicker,
  HyperliquidPerpSnapshot,
  NormalizedOrderBook,
} from "./types.js";

export interface VenuePricePoint {
  exchange: ExchangeId;
  market: string;
  price: number;
}

export interface VenueLatencyPoint {
  exchange: ExchangeId;
  latencyMs: number;
}

export interface CrossExchangeSpreadSummary {
  venueCount: number;
  cheapestAsk: VenuePricePoint | null;
  richestBid: VenuePricePoint | null;
  tightestSpread: { exchange: ExchangeId; spreadBps: number } | null;
  medianMidPrice: number | null;
  crossExchangeSpreadBps: number | null;
  fastestVenue: VenueLatencyPoint | null;
  slowestVenue: VenueLatencyPoint | null;
  medianLatencyMs: number | null;
}

export interface OrderBookImbalance {
  exchange: ExchangeId;
  market: string;
  levelsEvaluated: number;
  bidNotionalUsd: number;
  askNotionalUsd: number;
  /** Normalised imbalance in [-1, 1]: positive means heavier bid depth, negative means heavier ask depth. */
  imbalanceRatio: number;
  weightedMidPrice: number | null;
  topSpreadBps: number | null;
}

export interface HyperliquidFundingSummary {
  marketCount: number;
  totalOpenInterestUsd: number;
  totalDayNotionalVolumeUsd: number;
  averageAnnualisedPct: number | null;
  topPositiveFunding: { coin: string; fundingRateAnnualisedPct: number; markPrice: number }[];
  topNegativeFunding: { coin: string; fundingRateAnnualisedPct: number; markPrice: number }[];
}

export interface CandleRangeSummary {
  candleCount: number;
  open: number | null;
  high: number | null;
  low: number | null;
  close: number | null;
  returnPct: number | null;
  totalVolume: number;
  typicalPrice: number | null;
}

function round(value: number, decimals = 4): number {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

function median(sorted: readonly number[]): number | null {
  if (sorted.length === 0) return null;
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return sorted[mid] ?? null;
  const a = sorted[mid - 1];
  const b = sorted[mid];
  if (a === undefined || b === undefined) return null;
  return (a + b) / 2;
}

/** Summarises cross-exchange pricing, tightest venue spread and latency across normalised tickers. */
export function summariseCrossExchangeSpread(
  tickers: readonly ExchangeTicker[],
): CrossExchangeSpreadSummary {
  const valid = tickers.filter(
    (t) => Number.isFinite(t.bestBid) && Number.isFinite(t.bestAsk) && t.bestBid > 0 && t.bestAsk > 0,
  );
  if (valid.length === 0) {
    return {
      venueCount: 0,
      cheapestAsk: null,
      richestBid: null,
      tightestSpread: null,
      medianMidPrice: null,
      crossExchangeSpreadBps: null,
      fastestVenue: null,
      slowestVenue: null,
      medianLatencyMs: null,
    };
  }

  let cheapestAsk = valid[0]!;
  let richestBid = valid[0]!;
  let tightest = valid[0]!;
  let fastest = valid[0]!;
  let slowest = valid[0]!;

  for (const t of valid.slice(1)) {
    if (t.bestAsk < cheapestAsk.bestAsk) cheapestAsk = t;
    if (t.bestBid > richestBid.bestBid) richestBid = t;
    if (t.spreadBps < tightest.spreadBps) tightest = t;
    if (t.latencyMs < fastest.latencyMs) fastest = t;
    if (t.latencyMs > slowest.latencyMs) slowest = t;
  }

  const sortedMids = valid.map((t) => t.midPrice).sort((a, b) => a - b);
  const sortedLatencies = valid.map((t) => t.latencyMs).sort((a, b) => a - b);
  const medMid = median(sortedMids);
  const medLat = median(sortedLatencies);

  const crossSpreadBps =
    medMid && medMid > 0
      ? round(((richestBid.bestBid - cheapestAsk.bestAsk) / medMid) * 10_000, 2)
      : null;

  return {
    venueCount: valid.length,
    cheapestAsk: { exchange: cheapestAsk.exchange, market: cheapestAsk.market, price: cheapestAsk.bestAsk },
    richestBid: { exchange: richestBid.exchange, market: richestBid.market, price: richestBid.bestBid },
    tightestSpread: { exchange: tightest.exchange, spreadBps: round(tightest.spreadBps, 2) },
    medianMidPrice: medMid === null ? null : round(medMid, 6),
    crossExchangeSpreadBps: crossSpreadBps,
    fastestVenue: { exchange: fastest.exchange, latencyMs: round(fastest.latencyMs, 2) },
    slowestVenue: { exchange: slowest.exchange, latencyMs: round(slowest.latencyMs, 2) },
    medianLatencyMs: medLat === null ? null : round(medLat, 2),
  };
}

/** Computes top-N L2 order book notional depth, imbalance ratio and weighted mid price. */
export function computeOrderBookImbalance(
  book: NormalizedOrderBook,
  depth = 10,
): OrderBookImbalance {
  const n = Math.max(1, Math.floor(depth));
  const bids = book.bids.slice(0, n);
  const asks = book.asks.slice(0, n);

  const bidNotional = bids.reduce((sum, lvl) => sum + lvl.price * lvl.size, 0);
  const askNotional = asks.reduce((sum, lvl) => sum + lvl.price * lvl.size, 0);
  const totalNotional = bidNotional + askNotional;

  const topBid = bids[0];
  const topAsk = asks[0];
  let weightedMidPrice: number | null = null;
  let topSpreadBps: number | null = null;

  if (topBid && topAsk && topBid.price > 0 && topAsk.price > 0) {
    const mid = (topBid.price + topAsk.price) / 2;
    topSpreadBps = mid > 0 ? round(((topAsk.price - topBid.price) / mid) * 10_000, 2) : null;
    const totalTopSize = topBid.size + topAsk.size;
    weightedMidPrice =
      totalTopSize > 0
        ? round((topBid.price * topAsk.size + topAsk.price * topBid.size) / totalTopSize, 6)
        : round(mid, 6);
  }

  return {
    exchange: book.exchange,
    market: book.market,
    levelsEvaluated: Math.max(bids.length, asks.length),
    bidNotionalUsd: round(bidNotional, 2),
    askNotionalUsd: round(askNotional, 2),
    imbalanceRatio: totalNotional > 0 ? round((bidNotional - askNotional) / totalNotional, 4) : 0,
    weightedMidPrice,
    topSpreadBps,
  };
}

/** Ranks Hyperliquid perpetual markets by annualised funding extremes and aggregates OI and 24h volume. */
export function rankHyperliquidFundingExtremes(
  perps: readonly HyperliquidPerpSnapshot[],
  limit = 5,
): HyperliquidFundingSummary {
  if (perps.length === 0) {
    return {
      marketCount: 0,
      totalOpenInterestUsd: 0,
      totalDayNotionalVolumeUsd: 0,
      averageAnnualisedPct: null,
      topPositiveFunding: [],
      topNegativeFunding: [],
    };
  }

  const max = Math.max(1, Math.floor(limit));
  let totalOiUsd = 0;
  let totalVolUsd = 0;
  let fundingSum = 0;

  for (const p of perps) {
    totalOiUsd += p.openInterest * p.markPrice;
    totalVolUsd += p.dayNotionalVolumeUsd;
    fundingSum += p.fundingRateAnnualisedPct;
  }

  const byFundingDesc = [...perps].sort((a, b) => b.fundingRateAnnualisedPct - a.fundingRateAnnualisedPct);
  const topPositiveFunding = byFundingDesc
    .filter((p) => p.fundingRateAnnualisedPct > 0)
    .slice(0, max)
    .map((p) => ({
      coin: p.coin,
      fundingRateAnnualisedPct: round(p.fundingRateAnnualisedPct, 2),
      markPrice: p.markPrice,
    }));

  const topNegativeFunding = [...perps]
    .filter((p) => p.fundingRateAnnualisedPct < 0)
    .sort((a, b) => a.fundingRateAnnualisedPct - b.fundingRateAnnualisedPct)
    .slice(0, max)
    .map((p) => ({
      coin: p.coin,
      fundingRateAnnualisedPct: round(p.fundingRateAnnualisedPct, 2),
      markPrice: p.markPrice,
    }));

  return {
    marketCount: perps.length,
    totalOpenInterestUsd: round(totalOiUsd, 2),
    totalDayNotionalVolumeUsd: round(totalVolUsd, 2),
    averageAnnualisedPct: round(fundingSum / perps.length, 2),
    topPositiveFunding,
    topNegativeFunding,
  };
}

/** Summarises OHLCV candle series into period open/high/low/close, return percentage and volume. */
export function summariseCandleRange(candles: readonly Candle[]): CandleRangeSummary {
  if (candles.length === 0) {
    return {
      candleCount: 0,
      open: null,
      high: null,
      low: null,
      close: null,
      returnPct: null,
      totalVolume: 0,
      typicalPrice: null,
    };
  }

  const sorted = [...candles].sort((a, b) => a.timestamp - b.timestamp);
  const first = sorted[0]!;
  const last = sorted[sorted.length - 1]!;
  let high = -Infinity;
  let low = Infinity;
  let totalVolume = 0;

  for (const c of sorted) {
    if (c.high > high) high = c.high;
    if (c.low < low) low = c.low;
    totalVolume += c.volume;
  }

  const returnPct = first.open > 0 ? round(((last.close - first.open) / first.open) * 100, 4) : null;
  const typicalPrice = round((high + low + last.close) / 3, 6);

  return {
    candleCount: sorted.length,
    open: first.open,
    high,
    low,
    close: last.close,
    returnPct,
    totalVolume: round(totalVolume, 4),
    typicalPrice,
  };
}
