import type Anthropic from "@anthropic-ai/sdk";
import { betaZodTool } from "@anthropic-ai/sdk/helpers/beta/zod";
import { z } from "zod";
import {
  computeOrderBookImbalance,
  rankHyperliquidFundingExtremes,
  summariseCandleRange,
  summariseCrossExchangeSpread,
} from "./analytics.js";
import { fetchCandles } from "./candles.js";
import { inspectBase, searchMarkets } from "./markets.js";
import { fetchExchangeOrderBook, fetchHyperliquidPerps } from "./orderbook.js";
import { placeLimitOrder, type PlaceLimitOrderOptions } from "./orders.js";
import { bookToTicker, fetchTicker } from "./ticker.js";
import { ALL_EXCHANGES, INTERVALS, type ExchangeId, type ExchangeTicker } from "./types.js";
import { assertPositive, resolveExchanges, withTimeout } from "./validation.js";

const DEFAULT_TIMEOUT_MS = 12_000;

const exchangeSchema = z.enum(ALL_EXCHANGES).describe("Exchange id.");

const symbolSchema = z
  .string()
  .trim()
  .min(1)
  .describe("Base asset, for example BTC, ETH or SOL. Quote suffixes such as USDT or -PERP are stripped.");

const exchangesSchema = z
  .array(exchangeSchema)
  .optional()
  .describe("Subset of exchanges. Omit for the configured defaults (all 10 unless overridden).");

export interface MarketToolOptions {
  /** Default exchanges queried when the caller omits exchanges. Defaults to all 10 active Siebly exchanges. */
  exchanges?: readonly ExchangeId[];
  /** Per-exchange network timeout in milliseconds. Defaults to 12000. */
  timeoutMs?: number;
}

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

function resolveOptions(options: MarketToolOptions = {}): { exchanges: ExchangeId[]; timeoutMs: number } {
  const exchanges = resolveExchanges(options.exchanges);
  const timeoutMs = assertPositive(options.timeoutMs ?? DEFAULT_TIMEOUT_MS, "timeoutMs");
  return { exchanges, timeoutMs };
}

export function createTickerTool(options: MarketToolOptions = {}) {
  const defaults = resolveOptions(options);
  return betaZodTool({
    name: "get_crypto_ticker",
    description:
      "Live best bid, best ask, mid price and spread (bps) for a crypto asset across Hyperliquid, Binance, Bybit, OKX, Bitget, KuCoin, Gate.io, Coinbase, Kraken and HTX.",
    inputSchema: z.object({ symbol: symbolSchema, exchanges: exchangesSchema }),
    async run({ symbol, exchanges }) {
      const targets = resolveExchanges(exchanges, defaults.exchanges);
      const settled = await Promise.allSettled(
        targets.map((ex) => withTimeout(fetchTicker(ex, symbol), defaults.timeoutMs, ex)),
      );
      const tickers: ExchangeTicker[] = [];
      const errors: { exchange: ExchangeId; message: string }[] = [];
      settled.forEach((s, i) => {
        const exchange = targets[i];
        if (!exchange) return;
        if (s.status === "fulfilled") tickers.push(s.value);
        else errors.push({ exchange, message: errorMessage(s.reason) });
      });
      return JSON.stringify({ symbol, tickers, summary: summariseCrossExchangeSpread(tickers), errors });
    },
  });
}

export function createOrderBookTool(options: MarketToolOptions = {}) {
  const defaults = resolveOptions(options);
  return betaZodTool({
    name: "get_crypto_orderbook",
    description: "Live L2 order book (bids, asks, mid and spread) for one asset on one of 10 exchanges.",
    inputSchema: z.object({
      exchange: exchangeSchema,
      symbol: symbolSchema,
      depth: z.number().int().min(1).max(50).optional().describe("Levels per side. Defaults to 10."),
    }),
    async run({ exchange, symbol, depth }) {
      const levels = depth ?? 10;
      const book = await withTimeout(fetchExchangeOrderBook(exchange, symbol, levels), defaults.timeoutMs, exchange);
      const ticker = bookToTicker(book);
      return JSON.stringify({
        exchange,
        market: book.market,
        midPrice: ticker.midPrice,
        spreadBps: ticker.spreadBps,
        imbalance: computeOrderBookImbalance(book, levels),
        bids: book.bids.slice(0, levels),
        asks: book.asks.slice(0, levels),
        latencyMs: book.latencyMs,
      });
    },
  });
}

export function createCandlesTool(options: MarketToolOptions = {}) {
  const defaults = resolveOptions(options);
  return betaZodTool({
    name: "get_crypto_candles",
    description: "Live OHLCV candles for one asset on one of 10 exchanges.",
    inputSchema: z.object({
      exchange: exchangeSchema,
      symbol: symbolSchema,
      interval: z.enum(INTERVALS).optional().describe("Candle interval. Defaults to 1h."),
      limit: z.number().int().min(1).max(200).optional().describe("Number of candles. Defaults to 24."),
    }),
    async run({ exchange, symbol, interval, limit }) {
      const resolved = interval ?? "1h";
      const candles = await withTimeout(
        fetchCandles({ exchange, symbol, interval: resolved, limit: limit ?? 24 }),
        defaults.timeoutMs,
        exchange,
      );
      return JSON.stringify({ exchange, symbol, interval: resolved, summary: summariseCandleRange(candles), candles });
    },
  });
}

export function createMarketsTool(options: MarketToolOptions = {}) {
  const defaults = resolveOptions(options);
  return betaZodTool({
    name: "get_crypto_markets",
    description:
      "Live market and instrument lookup (symbol, status, tick size, step size, minimum size, max leverage) across 10 exchanges. Pass base for one primary market per exchange, or query for a free-text search.",
    inputSchema: z.object({
      base: z.string().trim().min(1).optional().describe("Base asset to inspect, for example BTC."),
      query: z.string().trim().optional().describe("Free-text symbol search when base is omitted."),
      exchanges: exchangesSchema,
      limit: z.number().int().min(1).max(100).optional().describe("Maximum markets returned. Defaults to 20."),
    }),
    async run({ base, query, exchanges, limit }) {
      const max = limit ?? 20;
      const lookup = { exchanges: resolveExchanges(exchanges, defaults.exchanges), timeoutMs: defaults.timeoutMs };
      const result = base ? await inspectBase(base, lookup) : await searchMarkets(query ?? "", { ...lookup, limit: max });
      return JSON.stringify({ ...result, markets: result.markets.slice(0, max) });
    },
  });
}

export function createHyperliquidFundingTool(options: MarketToolOptions = {}) {
  const defaults = resolveOptions(options);
  return betaZodTool({
    name: "get_hyperliquid_funding",
    description:
      "Live Hyperliquid perpetual funding rates (hourly and annualised), open interest, mark, oracle and mid prices, sorted by 24h notional volume.",
    inputSchema: z.object({
      coins: z.array(z.string().trim().min(1)).optional().describe('Coins to include, for example ["BTC", "ETH"]. Omit for top markets.'),
      limit: z.number().int().min(1).max(100).optional().describe("Maximum perps returned. Defaults to 15."),
    }),
    async run({ coins, limit }) {
      const perps = await withTimeout(fetchHyperliquidPerps(coins, limit ?? 15), defaults.timeoutMs, "hyperliquid");
      return JSON.stringify({ perps, summary: rankHyperliquidFundingExtremes(perps) });
    },
  });
}

export function createLimitOrderTool(options: PlaceLimitOrderOptions = {}) {
  return betaZodTool({
    name: "prepare_or_place_limit_order",
    description:
      "Validates a limit order against the live mid price and a USD notional cap. With dryRun true or omitted (the default) it returns the typed SDK request without sending it. With dryRun false and credentials configured it submits the order via the Siebly SDK.",
    inputSchema: z.object({
      exchange: exchangeSchema,
      symbol: symbolSchema,
      side: z.enum(["buy", "sell"]),
      size: z.number().positive().describe("Order size in base asset units."),
      price: z.number().positive().describe("Limit price in quote units."),
      dryRun: z.boolean().optional().describe("Omit or true to prepare only. False submits when credentials exist."),
    }),
    async run({ dryRun, ...input }) {
      return JSON.stringify(await placeLimitOrder({ ...input, dryRun: dryRun ?? true }, options));
    },
  });
}

export type AnyCryptoAnthropicTool =
  | ReturnType<typeof createTickerTool>
  | ReturnType<typeof createOrderBookTool>
  | ReturnType<typeof createCandlesTool>
  | ReturnType<typeof createMarketsTool>
  | ReturnType<typeof createHyperliquidFundingTool>
  | ReturnType<typeof createLimitOrderTool>;

export interface CryptoAnthropicToolsOptions extends PlaceLimitOrderOptions, MarketToolOptions {
  /** Include prepare_or_place_limit_order. Defaults to true; the tool itself still defaults to dry run. */
  includeOrderTool?: boolean;
}

/** Creates the full @anthropic-ai/sdk betaZodTool toolset ready for client.beta.messages.toolRunner(). */
export function createCryptoAnthropicTools(options: CryptoAnthropicToolsOptions = {}): AnyCryptoAnthropicTool[] {
  const { includeOrderTool = true, exchanges, timeoutMs, ...orderOptions } = options;
  const market: MarketToolOptions = { exchanges, timeoutMs };
  const tools: AnyCryptoAnthropicTool[] = [
    createTickerTool(market),
    createOrderBookTool(market),
    createCandlesTool(market),
    createMarketsTool(market),
    createHyperliquidFundingTool(market),
  ];
  return includeOrderTool ? [...tools, createLimitOrderTool(orderOptions)] : tools;
}

/** Converts the runnable tools to standard Anthropic.Tool definitions for client.messages.create(). */
export function toStandardTools(tools: readonly AnyCryptoAnthropicTool[]): Anthropic.Tool[] {
  const result: Anthropic.Tool[] = [];
  for (const tool of tools) {
    if ("input_schema" in tool) {
      result.push({
        name: tool.name,
        description: tool.description,
        input_schema: {
          ...tool.input_schema,
          required: tool.input_schema.required ? [...tool.input_schema.required] : undefined,
        },
      });
    }
  }
  return result;
}

/** Executes Anthropic tool_use content blocks against a created toolset and returns tool_result blocks. */
export async function handleToolUseBlocks(
  blocks: readonly Anthropic.ContentBlock[],
  tools: readonly AnyCryptoAnthropicTool[],
): Promise<Anthropic.ToolResultBlockParam[]> {
  const byName = new Map<string, AnyCryptoAnthropicTool>(tools.map((t) => [t.name, t]));
  const toolUses = blocks.filter((b): b is Anthropic.ToolUseBlock => b.type === "tool_use");

  return Promise.all(
    toolUses.map(async (block): Promise<Anthropic.ToolResultBlockParam> => {
      const tool = byName.get(block.name);
      if (!tool) {
        return {
          type: "tool_result",
          tool_use_id: block.id,
          is_error: true,
          content: `Unknown tool: ${block.name}`,
        };
      }
      try {
        const parsed = tool.parse(block.input);
        const output = await tool.run(parsed as never);
        return {
          type: "tool_result",
          tool_use_id: block.id,
          content: typeof output === "string" ? output : JSON.stringify(output),
        };
      } catch (err) {
        return {
          type: "tool_result",
          tool_use_id: block.id,
          is_error: true,
          content: errorMessage(err),
        };
      }
    }),
  );
}

export const DEFAULT_SYSTEM_PROMPT =
  "You answer questions about live crypto market data on Hyperliquid, Binance, Bybit, OKX, Bitget, KuCoin, Gate.io, Coinbase, Kraken and HTX. Always call a tool for prices, books, candles, markets or funding instead of guessing. Orders are prepared as dry runs unless the user explicitly asks to submit and credentials are configured. Do not give investment advice.";

export interface RunCryptoClaudeAgentOptions extends CryptoAnthropicToolsOptions {
  model?: string;
  maxTokens?: number;
  system?: string;
}

/** Runs a prompt through Claude using client.beta.messages.toolRunner() with all crypto tools attached. */
export async function runCryptoClaudeAgent(
  client: Anthropic,
  prompt: string,
  options: RunCryptoClaudeAgentOptions = {},
) {
  const {
    model = "claude-sonnet-4-5",
    maxTokens = 2048,
    system = DEFAULT_SYSTEM_PROMPT,
    ...toolOptions
  } = options;

  const tools = createCryptoAnthropicTools(toolOptions);
  return client.beta.messages.toolRunner({
    model,
    max_tokens: maxTokens,
    system,
    tools,
    messages: [{ role: "user", content: prompt }],
  });
}
