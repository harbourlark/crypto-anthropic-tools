# crypto-anthropic-tools

[![npm version](https://img.shields.io/npm/v/crypto-anthropic-tools.svg)](https://www.npmjs.com/package/crypto-anthropic-tools)
[![npm smoke](https://img.shields.io/badge/smoke-live%20mainnet%2010%2F10-brightgreen)](#verification)
[![Node.js >= 20](https://img.shields.io/badge/node-%3E%3D20-brightgreen)](https://nodejs.org/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.9-blue)](https://www.typescriptlang.org/)
[![Anthropic SDK](https://img.shields.io/badge/%40anthropic--ai%2Fsdk-tool%20use-orange)](https://github.com/anthropics/anthropic-sdk-typescript)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](./LICENSE)


Anthropic Claude SDK (`@anthropic-ai/sdk`) TypeScript tools for live crypto market data, Hyperliquid perpetual funding rates, order books, OHLCV candles, instrument metadata, and guarded limit orders across 10 exchanges.

Built on the [Siebly](https://siebly.io) exchange SDKs ([docs.siebly.com](https://docs.siebly.com/)). Zero API keys are needed for market data.

## Supported exchanges (10 Siebly SDKs)

| Exchange | Package | Documentation |
| --- | --- | --- |
| Hyperliquid | [`@siebly/hyperliquid-api`](https://github.com/sieblyio/hyperliquid-api) | [docs.siebly.com/hyperliquid/](https://docs.siebly.com/hyperliquid/) |
| Binance | [`binance`](https://github.com/sieblyio/binance) | [docs.siebly.com/binance/](https://docs.siebly.com/binance/) |
| Bybit | [`bybit-api`](https://github.com/sieblyio/bybit-api) | [docs.siebly.com/bybit/](https://docs.siebly.com/bybit/) |
| OKX | [`okx-api`](https://github.com/sieblyio/okx-api) | [docs.siebly.com/okx/](https://docs.siebly.com/okx/) |
| Bitget | [`bitget-api`](https://github.com/sieblyio/bitget-api) | [docs.siebly.com/bitget/](https://docs.siebly.com/bitget/) |
| KuCoin | [`kucoin-api`](https://github.com/sieblyio/kucoin-api) | [docs.siebly.com/kucoin/](https://docs.siebly.com/kucoin/) |
| Gate.io | [`gateio-api`](https://github.com/sieblyio/gateio-api) | [docs.siebly.com/gateio/](https://docs.siebly.com/gateio/) |
| Coinbase | [`coinbase-api`](https://github.com/sieblyio/coinbase-api) | [docs.siebly.com/coinbase/](https://docs.siebly.com/coinbase/) |
| Kraken | [`@siebly/kraken-api`](https://github.com/sieblyio/kraken-api) | [docs.siebly.com/kraken/](https://docs.siebly.com/kraken/) |
| HTX | [`@siebly/htx-api`](https://github.com/sieblyio/htx-api) | [docs.siebly.com/htx/](https://docs.siebly.com/htx/) |

## Tools included

1. `get_crypto_ticker` - Live best bid, best ask, mid price, and spread (bps) across all 10 exchanges.
2. `get_crypto_orderbook` - Live L2 order book depth, mid price, and spread on any of the 10 exchanges.
3. `get_crypto_candles` - Live OHLCV candlesticks on any of the 10 exchanges.
4. `get_crypto_markets` - Instrument lookup (symbol, status, tick size, step size, minimum size, max leverage).
5. `get_hyperliquid_funding` - Live Hyperliquid perpetual funding rates (hourly and annualised), open interest, mark, oracle, and mid prices.
6. `prepare_or_place_limit_order` - Validates a limit order against the live mid price and a USD notional cap. Defaults to dry-run mode; live submission requires explicit opt-in and credentials.

## Quick start

```bash
git clone https://github.com/harbourlark/crypto-anthropic-tools.git
cd crypto-anthropic-tools
npm install
npm run smoke
```

`npm run smoke` runs live mainnet checks across all 10 exchanges without requiring `ANTHROPIC_API_KEY` or any exchange API keys.

### With `client.beta.messages.toolRunner()`

```ts
import Anthropic from "@anthropic-ai/sdk";
import { createCryptoAnthropicTools, DEFAULT_SYSTEM_PROMPT } from "crypto-anthropic-tools";

const client = new Anthropic();
const tools = createCryptoAnthropicTools({ includeOrderTool: false });

const finalMessage = await client.beta.messages.toolRunner({
  model: "claude-sonnet-4-5",
  max_tokens: 2048,
  system: DEFAULT_SYSTEM_PROMPT,
  tools,
  messages: [
    {
      role: "user",
      content: "Compare live BTC spreads on Hyperliquid, Binance and Kraken, and check top Hyperliquid funding rates.",
    },
  ],
});

console.log(finalMessage.content);
```

### With standard `client.messages.create()`

```ts
import Anthropic from "@anthropic-ai/sdk";
import {
  createCryptoAnthropicTools,
  handleToolUseBlocks,
  toStandardTools,
} from "crypto-anthropic-tools";

const client = new Anthropic();
const tools = createCryptoAnthropicTools({ includeOrderTool: false });

const response = await client.messages.create({
  model: "claude-sonnet-4-5",
  max_tokens: 1024,
  tools: toStandardTools(tools),
  messages: [{ role: "user", content: "What is the current ETH order book spread on Hyperliquid?" }],
});

const toolResults = await handleToolUseBlocks(response.content, tools);
```

## Architecture

```
 Claude (client.beta.messages.toolRunner / client.messages.create)
                     |
           tool_use / tool_result
                     |
     createCryptoAnthropicTools(options)   <- MarketToolOptions + PlaceLimitOrderOptions
                     |
   validation.ts (symbols, exchanges, bounds, timeouts, guardrails)
                     |
   clients.ts (lazy cached Siebly REST clients, one per exchange)
                     |
 +-------------+---------+----------+---------+------------+
 | @siebly/hyperliquid-api | binance | bybit-api | okx-api  |
 | bitget-api | kucoin-api | gateio-api | coinbase-api      |
 | @siebly/kraken-api | @siebly/htx-api                    |
 +---------------------------------------------------------+
```

Every exchange call goes through a Siebly SDK. There are no hardcoded REST or WebSocket URLs and no raw `fetch()` calls, so endpoint changes and request signing stay inside the maintained SDKs.

## Analytics helpers (`crypto-anthropic-tools/analytics`)

Every market data tool attaches a structured `summary` (or `imbalance` on order books) to its JSON tool result so Claude does not need to hand-calculate cross-exchange spreads, book imbalance, or funding totals. You can also import the pure zero-network analytics functions directly from `crypto-anthropic-tools/analytics`:

- `summariseCrossExchangeSpread(tickers)`: cheapest ask venue, richest bid venue, tightest spread venue, median mid price, cross-venue spread (bps), and latency summary.
- `computeOrderBookImbalance(book, depth)`: top-N bid/ask notional USD, normalised imbalance ratio (`-1` to `1`), weighted mid price, and top spread (bps).
- `rankHyperliquidFundingExtremes(perps, limit)`: top positive and negative annualised funding markets, aggregate open interest USD, and 24h notional volume.
- `summariseCandleRange(candles)`: period open/high/low/close, percentage return, total volume, and typical price.

## Testing & CI

```bash
npm run typecheck
npm run build
npm test          # zero-network node:test unit suite
npm run smoke     # live zero-key mainnet check across all 10 exchanges
```

## Options

`createCryptoAnthropicTools(options?: CryptoAnthropicToolsOptions)` returns an array of runnable `betaZodTool` tools.

| Option | Type | Default | Description |
| --- | --- | --- | --- |
| `exchanges` | `ExchangeId[]` | all 10 | Default exchanges when a tool call omits `exchanges`. Duplicates are removed and unknown ids are rejected. |
| `timeoutMs` | `number` | `12000` | Per-exchange network timeout for market data tools. Must be positive. |
| `includeOrderTool` | `boolean` | `true` | Set `false` for a read-only toolset (5 tools). |
| `credentials` | `ExchangeCredentials` | none | Per-exchange keys, only used when `dryRun: false`. |
| `maxNotionalUsd` | `number` | `100` | Hard cap on order notional in USD. |
| `maxDistanceFromMidBps` | `number` | `1000` | Rejects limit prices further than this from the live mid. |

```ts
const tools = createCryptoAnthropicTools({
  exchanges: ["hyperliquid", "binance", "kraken"],
  timeoutMs: 8000,
  includeOrderTool: false,
});
```

## API reference

| Export | Description |
| --- | --- |
| `createCryptoAnthropicTools(options?)` | Full toolset for `toolRunner()`. |
| `createTickerTool`, `createOrderBookTool`, `createCandlesTool`, `createMarketsTool`, `createHyperliquidFundingTool` | Individual market data tools, each accepting `MarketToolOptions`. |
| `createLimitOrderTool(options?)` | Guarded, dry-run-by-default limit order tool. |
| `toStandardTools(tools)` | Converts tools to `Anthropic.Tool[]` for `client.messages.create()`. |
| `handleToolUseBlocks(blocks, tools)` | Runs `tool_use` blocks and returns `tool_result` blocks (errors become `is_error: true`). |
| `runCryptoClaudeAgent(client, prompt, options?)` | One-call helper around `client.beta.messages.toolRunner()`. |
| `getPublicClient(exchange)`, `getHtxFuturesClient()`, `clearClientCache()` | Lazy Siebly REST client cache. Clients are created on first use and reused. |
| `fetchTicker`, `fetchExchangeOrderBook`, `fetchCandles`, `fetchMarkets`, `inspectBase`, `searchMarkets`, `fetchHyperliquidPerps` | Plain data helpers, usable without Claude. |
| `placeLimitOrder`, `prepareLimitOrder`, `submitPreparedOrder` | Order helpers with the same guardrails. |
| `assertSymbol`, `assertExchange`, `resolveExchanges`, `assertRange`, `assertPositive`, `withTimeout` | Validation helpers. |

## Verification

```bash
npm run typecheck && npm run build && npm run smoke && npm pack --dry-run
```

`npm run smoke` needs no keys. It checks live mainnet tickers and candles on all 10 exchanges, order books, market lookup, Hyperliquid funding, dry-run orders, client cache reuse, exchange deduplication, and rejection of blank symbols, unknown exchanges, bad limits, bad timeouts, missing credentials, notional caps and price-distance guardrails.

## API key security

Market data tools require no exchange credentials. If you enable live order placement via `prepare_or_place_limit_order`:

- Always restrict exchange API keys with strict IP whitelists.
- Grant only the minimum permissions required for your workflow (trade only, never withdrawals).
- On Hyperliquid, use a dedicated API (agent) wallet rather than your main wallet private key. See [docs.siebly.com/hyperliquid/](https://docs.siebly.com/hyperliquid/).
- Keep `dryRun: true` and set conservative `maxNotionalUsd` caps while testing.
- Load secrets from environment variables or a secrets manager and never commit them.

See [SECURITY.md](./SECURITY.md) for reporting issues.

## Troubleshooting

- **`Unknown exchange "x"`**: use one of `hyperliquid`, `binance`, `bybit`, `okx`, `bitget`, `kucoin`, `gateio`, `coinbase`, `kraken`, `htx`.
- **`symbol must be a non-empty asset symbol`**: pass a base asset such as `BTC`. Suffixes like `USDT` or `-PERP` are stripped for you.
- **`timed out after`**: one exchange was slow; other results still return in `tickers`, and failures appear in `errors`. Raise `timeoutMs` if needed.
- **`No credentials configured for <exchange>`**: pass keys via `createCryptoAnthropicTools({ credentials })`, or keep `dryRun` on.
- **Geo-restricted responses**: some exchanges limit access by region. Pass a smaller `exchanges` list.

## Siebly SDKs and docs

- Hyperliquid: [`@siebly/hyperliquid-api`](https://github.com/sieblyio/hyperliquid-api) - [docs.siebly.com/hyperliquid/](https://docs.siebly.com/hyperliquid/)
- Binance: [`binance`](https://github.com/sieblyio/binance) - [siebly.io](https://siebly.io)
- Bybit: [`bybit-api`](https://github.com/sieblyio/bybit-api) - [siebly.com](https://siebly.com)
- OKX: [`okx-api`](https://github.com/sieblyio/okx-api) - [docs.siebly.com](https://docs.siebly.com/)
- Bitget: [`bitget-api`](https://github.com/sieblyio/bitget-api) - [siebly.io](https://siebly.io)
- KuCoin: [`kucoin-api`](https://github.com/sieblyio/kucoin-api) - [siebly.com](https://siebly.com)
- Gate: [`gateio-api`](https://github.com/sieblyio/gateio-api) - [docs.siebly.com](https://docs.siebly.com/)
- Coinbase: [`coinbase-api`](https://github.com/sieblyio/coinbase-api) - [siebly.io](https://siebly.io)
- Kraken: [`@siebly/kraken-api`](https://github.com/sieblyio/kraken-api) - [siebly.com](https://siebly.com)
- HTX: [`@siebly/htx-api`](https://github.com/sieblyio/htx-api) - [docs.siebly.com](https://docs.siebly.com/)

## Related projects

- [crypto-mastra-tools](https://github.com/harbourlark/crypto-mastra-tools) - the same 10-exchange toolset for Mastra agents.
- [Siebly](https://siebly.io) - open-source TypeScript and JavaScript SDKs for crypto exchange APIs ([siebly.com](https://siebly.com), [docs.siebly.com](https://docs.siebly.com/)).

## Contributing

See [CONTRIBUTING.md](./CONTRIBUTING.md) and [CHANGELOG.md](./CHANGELOG.md).

## License

MIT
