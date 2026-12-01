/**
 * Keeper demo: create a market whose spec_hash matches a spec file the keeper
 * can read, so the whole loop (attest → wait → finalize) runs unattended.
 *
 *   pnpm exec tsx scripts/keeper-demo.ts
 *   pnpm --filter @verdict/keeper start
 *
 * Env: SOLANA_RPC_URL (default http://127.0.0.1:18899), ANCHOR_WALLET.
 */
import { createRequire } from "node:module";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { resolve } from "node:path";
import {
  Connection,
  Keypair,
  PublicKey,
  SystemProgram,
  SYSVAR_RENT_PUBKEY,
  Transaction,
  TransactionInstruction,
  sendAndConfirmTransaction,
} from "@solana/web3.js";
import { hashSpec, parseSpec } from "../packages/core/src/spec.js";

const require = createRequire(import.meta.url);
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { PmAmmClient } = require("@pm-amm/sdk");

const RPC = process.env.SOLANA_RPC_URL ?? "http://127.0.0.1:18899";
const VERDICT = new PublicKey(
  process.env.VERDICT_PROGRAM_ID ?? "9c8wiNWDMW6QQeq5W2JBroWwy2TtpnVdCo8iJ8ZQzszJ"
);
const PM_AMM = new PublicKey(
  process.env.PM_AMM_PROGRAM_ID ?? "GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y"
);
const USDC = new PublicKey(
  process.env.PM_AMM_COLLATERAL_MINT ?? "3WQ8hCqTNwjrh8WzE2XyoZoUrd1miPcwWfMkmFPUMEWZ"
);
const TOKEN_PROGRAM_ID = new PublicKey("TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA");
const METAPLEX = new PublicKey("metaqbxxUerdq28cj1RbAWkYQm3ybzjb6a8bt518x1s");
const WALLET_PATH = process.env.ANCHOR_WALLET ?? resolve(homedir(), ".config/solana/id.json");

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function disc(name: string): Buffer {
  return createHash("sha256").update(`global:${name}`).digest().subarray(0, 8);
}
function u64le(v: bigint): Buffer {
  const b = Buffer.alloc(8);
  b.writeBigUInt64LE(v);
  return b;
}
function i64le(v: bigint): Buffer {
  const b = Buffer.alloc(8);
  b.writeBigInt64LE(v);
  return b;
}
function borshString(s: string): Buffer {
  const raw = Buffer.from(s, "utf8");
  const len = Buffer.alloc(4);
  len.writeUInt32LE(raw.length);
  return Buffer.concat([len, raw]);
}
function pda(seeds: Buffer[], program: PublicKey): PublicKey {
  return PublicKey.findProgramAddressSync(seeds, program)[0];
}
async function clusterNow(connection: Connection): Promise<number> {
  for (let i = 0; i < 10; i++) {
    try {
      const slot = await connection.getSlot("confirmed");
      const t = await connection.getBlockTime(slot);
      if (t) return t;
    } catch {
      // retry
    }
    await sleep(500);
  }
  return Math.floor(Date.now() / 1000);
}

async function main(): Promise<void> {
  const wallet = Keypair.fromSecretKey(
    Uint8Array.from(JSON.parse(readFileSync(WALLET_PATH, "utf8")))
  );
  const connection = new Connection(RPC, "confirmed");
  const client = PmAmmClient.readOnly(connection, PM_AMM, USDC);

  const chainNow = await clusterNow(connection);
  const marketId = BigInt(Date.now());
  const market = client.marketPda(marketId);
  const yesMint = client.yesMint(market);
  const noMint = client.noMint(market);
  const vault = client.marketVault(market);
  const yesMetadata = client.metadataPda(yesMint);
  const noMetadata = client.metadataPda(noMint);
  const authority = pda([Buffer.from("authority")], VERDICT);
  const specAddress = pda([Buffer.from("spec"), market.toBuffer()], VERDICT);

  const endTs = chainNow + 315;
  const name = `Keeper demo ${marketId}`;
  const rawSpec = {
    v: 1,
    market: market.toBase58(),
    question: "SOL-PERP funding rate >= 0.01% per 8h (keeper demo)?",
    source: {
      kind: "funding",
      url: "https://fapi.binance.com/fapi/v1/premiumIndex?symbol=SOLUSDT",
      pick: "lastFundingRate",
      scale: 100,
      at: new Date(endTs * 1000).toISOString(),
    },
    rule: { op: "gte", threshold: 0.01 },
    disputeSecs: 60,
  };
  const spec = parseSpec(rawSpec);
  const specHashHex = hashSpec(spec);
  const specHash = Buffer.from(specHashHex, "hex");

  mkdirSync(resolve("specs"), { recursive: true });
  const specPath = resolve("specs", `demo-${marketId}.json`);
  writeFileSync(specPath, JSON.stringify(spec, null, 2) + "\n");

  const data = Buffer.concat([
    disc("create_market"),
    u64le(marketId),
    specHash,
    borshString(name),
    i64le(BigInt(endTs)),
    (() => {
      const b = Buffer.alloc(2);
      b.writeUInt16LE(5000);
      return b;
    })(),
    i64le(BigInt(endTs)),
    i64le(60n),
    u64le(10_000_000n),
  ]);

  const ix = new TransactionInstruction({
    programId: VERDICT,
    keys: [
      { pubkey: wallet.publicKey, isSigner: true, isWritable: true },
      { pubkey: authority, isSigner: false, isWritable: true },
      { pubkey: market, isSigner: false, isWritable: true },
      { pubkey: yesMint, isSigner: false, isWritable: true },
      { pubkey: noMint, isSigner: false, isWritable: true },
      { pubkey: vault, isSigner: false, isWritable: true },
      { pubkey: yesMetadata, isSigner: false, isWritable: true },
      { pubkey: noMetadata, isSigner: false, isWritable: true },
      { pubkey: specAddress, isSigner: false, isWritable: true },
      { pubkey: USDC, isSigner: false, isWritable: false },
      { pubkey: PM_AMM, isSigner: false, isWritable: false },
      { pubkey: METAPLEX, isSigner: false, isWritable: false },
      { pubkey: TOKEN_PROGRAM_ID, isSigner: false, isWritable: false },
      { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
      { pubkey: SYSVAR_RENT_PUBKEY, isSigner: false, isWritable: false },
    ],
    data,
  });

  const signature = await sendAndConfirmTransaction(connection, new Transaction().add(ix), [
    wallet,
  ], { commitment: "confirmed" });

  console.log(`RPC           ${RPC}`);
  console.log(`market        ${market.toBase58()}`);
  console.log(`spec          ${specAddress.toBase58()}`);
  console.log(`spec file     ${specPath}`);
  console.log(`spec hash     ${specHashHex}`);
  console.log(`end_ts        ${endTs} (${new Date(endTs * 1000).toISOString()})`);
  console.log(`create tx     ${signature}`);
  console.log("\nStart the keeper with:");
  console.log(`  SOLANA_RPC_URL=${RPC} pnpm --filter @verdict/keeper start`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
