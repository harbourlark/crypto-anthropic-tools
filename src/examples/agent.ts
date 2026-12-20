import Anthropic from "@anthropic-ai/sdk";
import { runCryptoClaudeAgent } from "../index.js";

async function main() {
  const client = new Anthropic();
  const prompt =
    process.argv.slice(2).join(" ") ||
    "Compare live BTC mid prices across Hyperliquid, Binance, Coinbase and Kraken, and list the top 3 Hyperliquid perpetual funding rates.";

  const finalMessage = await runCryptoClaudeAgent(client, prompt, {
    includeOrderTool: false,
  });

  for (const block of finalMessage.content) {
    if (block.type === "text") {
      console.log(block.text);
    }
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
