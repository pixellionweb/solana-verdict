/**
 * Smoke test for the Pyth adapter (Pyth Core requires an API key).
 *
 *   source scripts/env.sh
 *   pnpm exec tsx scripts/pyth-smoke.ts
 */
import { pythAdapter } from "../packages/core/src/adapters/pyth.js";

const FEED =
  process.env.PYTH_SOL_USD_FEED ??
  "ef0d8b6fda2ceba41da15d4095d1da392a0d2f8ed0c6c7bc0f4cfac8c280b56d";

async function main() {
  const reading = await pythAdapter.read({
    source: {
      url: "https://pyth.dourolabs.app/hermes",
      pick: FEED,
      scale: 1,
      at: new Date().toISOString(),
    },
    rule: { op: "gte", threshold: 0 },
  });

  console.log(`SOL/USD = ${reading.value}`);
  console.log(`raw bytes = ${reading.raw.length}`);
  console.log(`source = ${reading.sourceUrl}`);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
