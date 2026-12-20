import type Anthropic from "@anthropic-ai/sdk";
import {
  createCryptoAnthropicTools,
  handleToolUseBlocks,
  toStandardTools,
  type HyperliquidPerpSnapshot,
} from "../index.js";

async function main() {
  const tools = createCryptoAnthropicTools();
  const standardTools = toStandardTools(tools);
  console.log(`[1/7] Tools registered: ${standardTools.length} (${standardTools.map((t) => t.name).join(", ")})`);

  const byName = new Map(tools.map((t) => [t.name, t]));
  const callTool = async (name: string, input: Record<string, unknown>) => {
    const tool = byName.get(name);
    if (!tool) throw new Error(`Missing tool ${name}`);
    const parsed = tool.parse(input);
    const raw = await tool.run(parsed as never);
    return JSON.parse(typeof raw === "string" ? raw : JSON.stringify(raw));
  };

  const tickerRes = await callTool("get_crypto_ticker", { symbol: "BTC" });
  console.log(
    `[2/7] get_crypto_ticker BTC: ${tickerRes.tickers.length}/10 exchanges ok, ${tickerRes.errors.length} errors`,
  );
  if (tickerRes.errors.length > 0) {
    console.log("      errors:", tickerRes.errors);
  }

  const bookRes = await callTool("get_crypto_orderbook", {
    exchange: "hyperliquid",
    symbol: "ETH",
    depth: 5,
  });
  console.log(
    `[3/7] get_crypto_orderbook hyperliquid ETH: mid=$${bookRes.midPrice.toFixed(2)}, spread=${bookRes.spreadBps.toFixed(3)} bps (${bookRes.bids.length} bids, ${bookRes.asks.length} asks)`,
  );

  const candlesRes = await callTool("get_crypto_candles", {
    exchange: "hyperliquid",
    symbol: "BTC",
    interval: "1h",
    limit: 12,
  });
  const latestBtcClose: number = candlesRes.candles.at(-1)?.close ?? 50000;
  console.log(
    `[4/7] get_crypto_candles hyperliquid BTC 1h: ${candlesRes.candles.length} bars, latest close=$${latestBtcClose}`,
  );

  const marketsRes = await callTool("get_crypto_markets", {
    base: "BTC",
    exchanges: ["hyperliquid", "binance", "bybit", "kraken", "htx"],
  });
  console.log(
    `[5/7] get_crypto_markets BTC (5 exchanges): ${marketsRes.markets.length} markets returned`,
  );

  const fundingRes: { perps: HyperliquidPerpSnapshot[] } = await callTool("get_hyperliquid_funding", {
    coins: ["BTC", "ETH", "SOL"],
  });
  console.log(
    `[6/7] get_hyperliquid_funding BTC/ETH/SOL: ${fundingRes.perps.map((p) => `${p.coin}=${(p.fundingRate1h * 100).toFixed(4)}%/h (${p.fundingRateAnnualisedPct.toFixed(2)}% ann)`).join(", ")}`,
  );

  const mockBlocks: Anthropic.ContentBlock[] = [
    {
      type: "tool_use",
      id: "toolu_smoke_order_1",
      caller: { type: "direct" },
      name: "prepare_or_place_limit_order",
      input: {
        exchange: "hyperliquid",
        symbol: "BTC",
        side: "buy",
        size: 0.001,
        price: Math.round(latestBtcClose * 0.99),
        dryRun: true,
      },
    },
  ];
  const results = await handleToolUseBlocks(mockBlocks, tools);
  const first = results[0];
  if (!first || first.is_error) {
    throw new Error(`handleToolUseBlocks failed: ${JSON.stringify(first)}`);
  }
  const orderRes = JSON.parse(typeof first.content === "string" ? first.content : "{}");
  console.log(
    `[7/7] handleToolUseBlocks dry-run order: submitted=${Boolean(orderRes.submitted)}, market=${orderRes.market ?? "ok"}, notionalUsd=${orderRes.notionalUsd ?? "n/a"}`,
  );
  console.log("ALL 7 SMOKE CHECKS PASSED.");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
