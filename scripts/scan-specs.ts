/**
 * Print every Spec account on devnet with its state and resolve time.
 *
 *   source scripts/env.sh
 *   pnpm exec tsx scripts/scan-specs.ts
 */
import { Connection } from "@solana/web3.js";
import { scanSpecs, STATE_LABEL } from "../apps/web/lib/verdict.js";

async function main() {
  const connection = new Connection(
    process.env.SOLANA_RPC_URL ?? "https://api.devnet.solana.com",
    "confirmed"
  );
  const specs = await scanSpecs(connection);
  for (const spec of specs) {
    console.log(
      [
        spec.market.toBase58(),
        `state=${spec.state} (${STATE_LABEL[spec.state]})`,
        `resolveAt=${new Date(spec.resolveAt * 1000).toISOString()}`,
        `disputeSecs=${spec.disputeSecs}`,
        `bond=${spec.bond}`,
      ].join("  ")
    );
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
