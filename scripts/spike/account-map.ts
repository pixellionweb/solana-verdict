/**
 * E0.3 — print the account list the official pm-AMM SDK builds for
 * `initialize_market` / `resolve_market`, and compare it with the list the
 * Verdict program uses (docs/cpi-accounts.md).
 *
 * Read-only: builds instructions, never sends them.
 *
 * Run: pnpm exec tsx scripts/spike/account-map.ts
 */
import { createRequire } from "node:module";
import { Connection, PublicKey } from "@solana/web3.js";

const require = createRequire(import.meta.url);
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { PmAmmClient } = require("@pm-amm/sdk");

const RPC = process.env.SOLANA_RPC_URL ?? "http://127.0.0.1:18899";
const PM_AMM_PROGRAM_ID = new PublicKey(
  process.env.PM_AMM_PROGRAM_ID ?? "GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y"
);
const COLLATERAL_MINT = new PublicKey(
  process.env.PM_AMM_COLLATERAL_MINT ?? "3WQ8hCqTNwjrh8WzE2XyoZoUrd1miPcwWfMkmFPUMEWZ"
);

async function main(): Promise<void> {
  const connection = new Connection(RPC, "confirmed");
  const client = PmAmmClient.readOnly(connection, PM_AMM_PROGRAM_ID, COLLATERAL_MINT);

  const marketId = 42n;
  const market = client.marketPda(marketId);
  const authority = new PublicKey("AqXRgTbG18FvZ8M5hyKWQAFN9D5vkrBPYywxW9RW7nsN");

  const ix = await client.ix.initializeMarket({
    authority,
    marketId,
    endTs: BigInt(Math.floor(Date.now() / 1000) + 3600),
    name: "account map",
    initialPriceBps: 5000,
  });

  console.log(`program             ${ix.programId.toBase58()}`);
  console.log(`discriminator       ${[...ix.data.subarray(0, 8)].join(",")}`);
  console.log(`data length         ${ix.data.length}`);
  console.log("accounts:");
  ix.keys.forEach((k: any, i: number) => {
    console.log(
      `${String(i).padStart(2)}  ${k.pubkey.toBase58().padEnd(44)} signer=${String(
        k.isSigner
      ).padEnd(5)} writable=${k.isWritable}`
    );
  });

  console.log("\nderived market PDAs:");
  console.log(`market       ${market.toBase58()}`);
  console.log(`yes mint     ${client.yesMint(market).toBase58()}`);
  console.log(`no mint      ${client.noMint(market).toBase58()}`);
  console.log(`vault        ${client.marketVault(market).toBase58()}`);
  console.log(`yes metadata ${client.metadataPda(client.yesMint(market)).toBase58()}`);
  console.log(`no metadata  ${client.metadataPda(client.noMint(market)).toBase58()}`);

  const resolveIx = await client.ix.resolveMarket({ signer: authority, market, side: "yes" });
  console.log("\nresolve_market:");
  console.log(`discriminator       ${[...resolveIx.data.subarray(0, 8)].join(",")}`);
  console.log(`data length         ${resolveIx.data.length}`);
  resolveIx.keys.forEach((k: any, i: number) => {
    console.log(
      `${String(i).padStart(2)}  ${k.pubkey.toBase58().padEnd(44)} signer=${String(
        k.isSigner
      ).padEnd(5)} writable=${k.isWritable}`
    );
  });
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
