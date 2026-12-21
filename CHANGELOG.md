# Changelog

## 0.2.0 - 2026-12-21

- Added pure zero-network analytics module (`src/analytics.ts`, exported from both root and `crypto-anthropic-tools/analytics` subpath): `summariseCrossExchangeSpread`, `computeOrderBookImbalance`, `rankHyperliquidFundingExtremes`, and `summariseCandleRange`.
- Enriched `get_crypto_ticker`, `get_crypto_orderbook`, `get_crypto_candles`, and `get_hyperliquid_funding` tool outputs with structured `summary` and `imbalance` fields alongside existing response payloads (non-breaking).
- Added a zero-network `node:test` unit test suite (`test/analytics-and-tools.test.mjs`) wired into `npm test`, `prepublishOnly`, and GitHub Actions CI (`.github/workflows/ci.yml`, Node 20 & 22).
- Expanded `npm run smoke` to verify live mainnet `summary` and `imbalance` outputs across all 10 active Siebly SDKs.

## 0.1.1 - 2026-12-21

- Added `src/clients.ts` lazy per-exchange Siebly REST client cache (`getPublicClient`, `getHtxFuturesClient`, `clearClientCache`) replacing per-call client instantiation in order books, candles, markets and orders.
- Added `src/validation.ts` (`assertSymbol`, `assertExchange`, `resolveExchanges` with deduplication, `assertRange`, `assertPositive`, `withTimeout`) wired into tools, data helpers and order guardrails.
- Added `MarketToolOptions` (`exchanges`, `timeoutMs`) to `createCryptoAnthropicTools`, `runCryptoClaudeAgent` and each market data tool factory, without breaking existing callers.
- Fixed the credentials error message to reference `createCryptoAnthropicTools({ credentials })`.
- Updated `package.json` with `author`, `./package.json` export, `prepublishOnly`, a clean `files` list and broader keywords.
- Expanded the zero-key live mainnet `npm run smoke` with client cache, deduplication, rejection and guardrail checks.
- Expanded `README.md` and added `SECURITY.md`, `CONTRIBUTING.md` and `CHANGELOG.md`.

## 0.1.0 - 2026-12-20

- Initial release: Anthropic Claude SDK (`@anthropic-ai/sdk`) tools for live crypto market data, Hyperliquid funding and dry-run-by-default limit orders across 10 exchanges via Siebly SDKs.
