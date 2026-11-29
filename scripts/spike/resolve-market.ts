/**
 * E0.4 CPI spike — step 2.
 *
 * Resolves the market created by `create-market.ts` from Verdict's PDA. pm-AMM
 * only accepts `market.authority` as the signer, so success proves the PDA-signed
 * CPI path works.
 *
 * Run (after the market's end_ts):
 *   pnpm tsx scripts/spike/resolve-market.ts
 *
 * Env:
 *   SOLANA_RPC_URL   default http://127.0.0.1:18899
 *   WINNING_SIDE     0 = YES, 1 = NO (default 0)
 *   WAIT             set to 1 to sleep until end_ts instead of failing
 */
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { homedir } from "node:os";
import { resolve } from "node:path";
import {
  Connection,
  Keypair,
  PublicKey,
  Transaction,
  TransactionInstruction,
  sendAndConfirmTransaction,
} from "@solana/web3.js";

const require = createRequire(import.meta.url);
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { PmAmmClient } = require("@pm-amm/sdk");

const RPC = process.env.SOLANA_RPC_URL ?? "http://127.0.0.1:18899";
const VERDICT_PROGRAM_ID = new PublicKey(
  process.env.VERDICT_PROGRAM_ID ?? "9c8wiNWDMW6QQeq5W2JBroWwy2TtpnVdCo8iJ8ZQzszJ"
);
const PM_AMM_PROGRAM_ID = new PublicKey(
  process.env.PM_AMM_PROGRAM_ID ?? "GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y"
);
const COLLATERAL_MINT = new PublicKey(
  process.env.PM_AMM_COLLATERAL_MINT ?? "3WQ8hCqTNwjrh8WzE2XyoZoUrd1miPcwWfMkmFPUMEWZ"
);
const WALLET_PATH =
  process.env.ANCHOR_WALLET ?? resolve(homedir(), ".config/solana/id.json");
const STATE_PATH = resolve(process.cwd(), ".toolchain/spike-market.json");

function anchorDiscriminator(name: string): Buffer {
  return createHash("sha256").update(`global:${name}`).digest().subarray(0, 8);
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function main(): Promise<void> {
  const side = Number(process.env.WINNING_SIDE ?? 0);
  if (side !== 0 && side !== 1) throw new Error("WINNING_SIDE must be 0 (YES) or 1 (NO)");

  const state = JSON.parse(readFileSync(STATE_PATH, "utf8"));
  const market = new PublicKey(state.market);
  const marketId = BigInt(state.marketId);
  const endTs = Number(state.endTs);

  const wallet = Keypair.fromSecretKey(
    Uint8Array.from(JSON.parse(readFileSync(WALLET_PATH, "utf8")))
  );
  const connection = new Connection(RPC, "confirmed");
  const client = PmAmmClient.readOnly(connection, PM_AMM_PROGRAM_ID, COLLATERAL_MINT);

  const waitUntil = endTs + 2;
  if (Date.now() / 1000 < waitUntil) {
    if (process.env.WAIT === "1") {
      const ms = Math.ceil((waitUntil - Date.now() / 1000) * 1000);
      console.log(`market not expired yet, sleeping ${Math.ceil(ms / 1000)}s...`);
      await sleep(ms + 1000);
    } else {
      throw new Error(
        `market expires at ${new Date(endTs * 1000).toISOString()} — run again later or set WAIT=1`
      );
    }
  }

  const [authority] = PublicKey.findProgramAddressSync(
    [Buffer.from("authority")],
    VERDICT_PROGRAM_ID
  );

  const data = Buffer.concat([anchorDiscriminator("spike_resolve"), Buffer.from([side])]);
  const ix = new TransactionInstruction({
    programId: VERDICT_PROGRAM_ID,
    keys: [
      { pubkey: authority, isSigner: false, isWritable: false },
      { pubkey: market, isSigner: false, isWritable: true },
      { pubkey: PM_AMM_PROGRAM_ID, isSigner: false, isWritable: false },
    ],
    data,
  });

  console.log(`market             ${market.toBase58()}`);
  console.log(`market id          ${marketId}`);
  console.log(`authority PDA      ${authority.toBase58()}`);
  console.log(`winning side       ${side === 0 ? "YES (0)" : "NO (1)"}`);

  const signature = await sendAndConfirmTransaction(connection, new Transaction().add(ix), [
    wallet,
  ], { commitment: "confirmed" });
  console.log(`\nresolve signature  ${signature}`);

  const fetched = await client.fetchMarket(market);
  if (!fetched) throw new Error("market account not found after resolve");
  const m = fetched as any;
  const actualAuthority = (m.authority?.toBase58?.() ?? String(m.authority)) as string;
  console.log(`\non-chain authority ${actualAuthority}`);
  console.log(`resolved           ${m.resolved}`);
  console.log(`winning_side       ${m.winningSide ?? m.winning_side}`);

  if (!m.resolved) throw new Error("market is not resolved");
  if (actualAuthority !== authority.toBase58()) throw new Error("authority mismatch");
  // pm-AMM stores 1 = YES, 2 = NO in Market.winning_side (Side enum is 0/1).
  const expectedStored = side === 0 ? 1 : 2;
  const stored = Number(m.winningSide ?? m.winning_side);
  if (stored !== expectedStored) {
    throw new Error(`winning_side mismatch: expected ${expectedStored}, got ${stored}`);
  }
  console.log("\nOK: resolved by PDA, winning_side matches");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
