# crypto-anthropic-tools

Anthropic Claude SDK (`@anthropic-ai/sdk`) TypeScript tools for live crypto market data, Hyperliquid perpetual funding rates, order books, OHLCV candles, instrument metadata, and guarded limit orders across 10 exchanges.

Built on the [Siebly](https://siebly.io) exchange SDKs ([docs.siebly.com](https://docs.siebly.com/)). Zero API keys are needed for market data.

## Supported exchanges (10 Siebly SDKs)

| Exchange | Package | Documentation |
| --- | --- | --- |
| Hyperliquid | [`@siebly/hyperliquid-api`](https://github.com/sieblyio/hyperliquid-api) | [docs.siebly.com/hyperliquid](https://docs.siebly.com/hyperliquid/) |
| Binance | [`binance`](https://github.com/sieblyio/binance) | [docs.siebly.com](https://docs.siebly.com/) |
| Bybit | [`bybit-api`](https://github.com/sieblyio/bybit-api) | [docs.siebly.com](https://docs.siebly.com/) |
| OKX | [`okx-api`](https://github.com/sieblyio/okx-api) | [docs.siebly.com](https://docs.siebly.com/) |
| Bitget | [`bitget-api`](https://github.com/sieblyio/bitget-api) | [docs.siebly.com](https://docs.siebly.com/) |
| KuCoin | [`kucoin-api`](https://github.com/sieblyio/kucoin-api) | [docs.siebly.com](https://docs.siebly.com/) |
| Gate.io | [`gateio-api`](https://github.com/sieblyio/gateio-api) | [docs.siebly.com](https://docs.siebly.com/) |
| Coinbase | [`coinbase-api`](https://github.com/sieblyio/coinbase-api) | [docs.siebly.com](https://docs.siebly.com/) |
| Kraken | [`@siebly/kraken-api`](https://github.com/sieblyio/kraken-api) | [docs.siebly.com](https://docs.siebly.com/) |
| HTX | [`@siebly/htx-api`](https://github.com/sieblyio/htx-api) | [docs.siebly.com](https://docs.siebly.com/) |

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

## API key security

Market data tools require no exchange credentials. If you enable live order placement via `prepare_or_place_limit_order`:

- Always restrict exchange API keys with strict IP whitelists.
- Grant only the minimum permissions required for your workflow (never enable withdrawals).
- On Hyperliquid, use a dedicated API/agent wallet rather than your main wallet private key.
- Keep `dryRun: true` and set conservative `maxNotionalUsd` caps while testing.

## Links

- Website: [siebly.io](https://siebly.io) / [siebly.com](https://siebly.com)
- Documentation: [docs.siebly.com](https://docs.siebly.com/) and [Hyperliquid SDK docs](https://docs.siebly.com/hyperliquid/)

## License

MIT
