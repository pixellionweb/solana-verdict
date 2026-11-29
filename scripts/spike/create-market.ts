/**
 * E0.4 CPI spike — step 1.
 *
 * Creates a pm-AMM market through the Verdict program, so that
 * `market.authority` is Verdict's `["authority"]` PDA instead of a wallet.
 *
 * Run (from the repo root, after `source scripts/env.sh`):
 *   pnpm tsx scripts/spike/create-market.ts
 *
 * Env:
 *   SOLANA_RPC_URL           default http://127.0.0.1:18899 (local validator)
 *   VERDICT_PROGRAM_ID       default: the devnet id from Anchor.toml
 *   PM_AMM_PROGRAM_ID        default: GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y
 *   PM_AMM_COLLATERAL_MINT   default: devnet mUSDC
 *   ANCHOR_WALLET            default: ~/.config/solana/id.json
 *   MARKET_ID                default: Date.now() (unique enough for a spike)
 *   MARKET_TTL_SECS          default 330 (pm-AMM requires > 300)
 */
import { createRequire } from "node:module";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { createHash } from "node:crypto";
import { homedir } from "node:os";
import { dirname, resolve } from "node:path";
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

// The SDK's ESM build imports BN from the CJS @anchor-lang/core package, which
// raw Node ESM cannot do. Loading the CJS build avoids the interop trap.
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
const TOKEN_PROGRAM_ID = new PublicKey("TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA");
const METAPLEX_PROGRAM_ID = new PublicKey("metaqbxxUerdq28cj1RbAWkYQm3ybzjb6a8bt518x1s");

const WALLET_PATH =
  process.env.ANCHOR_WALLET ?? resolve(homedir(), ".config/solana/id.json");
const STATE_PATH = resolve(process.cwd(), ".toolchain/spike-market.json");

function anchorDiscriminator(name: string): Buffer {
  return createHash("sha256").update(`global:${name}`).digest().subarray(0, 8);
}

function u64le(value: bigint): Buffer {
  const b = Buffer.alloc(8);
  b.writeBigUInt64LE(value);
  return b;
}

function i64le(value: bigint): Buffer {
  const b = Buffer.alloc(8);
  b.writeBigInt64LE(value);
  return b;
}

function borshString(value: string): Buffer {
  const raw = Buffer.from(value, "utf8");
  const len = Buffer.alloc(4);
  len.writeUInt32LE(raw.length);
  return Buffer.concat([len, raw]);
}

async function main(): Promise<void> {
  const wallet = Keypair.fromSecretKey(
    Uint8Array.from(JSON.parse(readFileSync(WALLET_PATH, "utf8")))
  );
  const connection = new Connection(RPC, "confirmed");
  const client = PmAmmClient.readOnly(connection, PM_AMM_PROGRAM_ID, COLLATERAL_MINT);

  const marketId = BigInt(process.env.MARKET_ID ?? Date.now());
  const ttl = Number(process.env.MARKET_TTL_SECS ?? 330);
  const name = (process.env.MARKET_NAME ?? "Verdict CPI spike").slice(0, 64);
  const endTs = BigInt(Math.floor(Date.now() / 1000) + ttl);

  const [authority] = PublicKey.findProgramAddressSync(
    [Buffer.from("authority")],
    VERDICT_PROGRAM_ID
  );
  const market = client.marketPda(marketId);
  const yesMint = client.yesMint(market);
  const noMint = client.noMint(market);
  const vault = client.marketVault(market);
  const yesMetadata = client.metadataPda(yesMint);
  const noMetadata = client.metadataPda(noMint);

  console.log(`RPC                 ${RPC}`);
  console.log(`payer               ${wallet.publicKey.toBase58()}`);
  console.log(`verdict program     ${VERDICT_PROGRAM_ID.toBase58()}`);
  console.log(`authority PDA       ${authority.toBase58()}`);
  console.log(`market id           ${marketId}`);
  console.log(`market PDA          ${market.toBase58()}`);
  console.log(`end_ts              ${endTs} (${new Date(Number(endTs) * 1000).toISOString()})`);

  const data = Buffer.concat([
    anchorDiscriminator("spike_create"),
    u64le(marketId),
    i64le(endTs),
    borshString(name),
    (() => {
      const b = Buffer.alloc(2);
      b.writeUInt16LE(5000);
      return b;
    })(),
  ]);

  const ix = new TransactionInstruction({
    programId: VERDICT_PROGRAM_ID,
    keys: [
      { pubkey: wallet.publicKey, isSigner: true, isWritable: true },
      { pubkey: authority, isSigner: false, isWritable: true },
      { pubkey: market, isSigner: false, isWritable: true },
      { pubkey: yesMint, isSigner: false, isWritable: true },
      { pubkey: noMint, isSigner: false, isWritable: true },
      { pubkey: vault, isSigner: false, isWritable: true },
      { pubkey: yesMetadata, isSigner: false, isWritable: true },
      { pubkey: noMetadata, isSigner: false, isWritable: true },
      { pubkey: COLLATERAL_MINT, isSigner: false, isWritable: false },
      { pubkey: PM_AMM_PROGRAM_ID, isSigner: false, isWritable: false },
      { pubkey: METAPLEX_PROGRAM_ID, isSigner: false, isWritable: false },
      { pubkey: TOKEN_PROGRAM_ID, isSigner: false, isWritable: false },
      { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
      { pubkey: SYSVAR_RENT_PUBKEY, isSigner: false, isWritable: false },
    ],
    data,
  });

  const tx = new Transaction().add(ix);
  const signature = await sendAndConfirmTransaction(connection, tx, [wallet], {
    commitment: "confirmed",
  });

  const state = {
    rpc: RPC,
    marketId: marketId.toString(),
    market: market.toBase58(),
    authority: authority.toBase58(),
    endTs: endTs.toString(),
    createSignature: signature,
  };
  mkdirSync(dirname(STATE_PATH), { recursive: true });
  writeFileSync(STATE_PATH, JSON.stringify(state, null, 2) + "\n");

  console.log(`\ncreate signature    ${signature}`);
  console.log(`state written       ${STATE_PATH}`);

  const fetched = await client.fetchMarket(market);
  if (!fetched) throw new Error("market account not found right after creation");
  const m = fetched as any;
  console.log(`\non-chain authority  ${m.authority?.toBase58?.() ?? m.authority}`);
  console.log(`resolved            ${m.resolved}`);
  console.log(`end_ts              ${m.endTs ?? m.end_ts}`);
  const expected = authority.toBase58();
  const actual = (m.authority?.toBase58?.() ?? String(m.authority)) as string;
  if (actual !== expected) {
    throw new Error(`authority mismatch: expected ${expected}, got ${actual}`);
  }
  console.log("\nOK: market.authority == Verdict PDA");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
