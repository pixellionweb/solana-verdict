/**
 * Verdict e2e (P1): create_market → post_attestation → finalize, plus the
 * dispute branch.
 *
 * Run against the local validator with the real pm-AMM program cloned:
 *   pnpm exec tsx scripts/e2e.ts happy
 *   pnpm exec tsx scripts/e2e.ts dispute
 *
 * Env:
 *   SOLANA_RPC_URL      default http://127.0.0.1:18899
 *   VERDICT_PROGRAM_ID  default from Anchor.toml
 *   ANCHOR_WALLET       default ~/.config/solana/id.json
 *
 * The script waits for real wall-clock expiries (create uses end_ts = now+315
 * because pm-AMM requires >300s; the dispute window is 60s), so a happy run
 * takes ~7 minutes and a dispute run ~6 minutes.
 */
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { homedir } from "node:os";
import { resolve } from "node:path";
import {
  ComputeBudgetProgram,
  Connection,
  Keypair,
  PublicKey,
  SystemProgram,
  SYSVAR_RENT_PUBKEY,
  Transaction,
  TransactionInstruction,
  sendAndConfirmTransaction,
} from "@solana/web3.js";
import {
  createAssociatedTokenAccountIdempotentInstruction,
  createTransferInstruction,
  getAssociatedTokenAddressSync,
} from "@solana/spl-token";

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

const DISPUTE_SECS = 60;
const RESOLVER_BOND = 10_000_000n; // 0.01 SOL
const TTL = 315; // pm-AMM requires end_ts > now + 300

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const now = () => Math.floor(Date.now() / 1000);

/** Current cluster time (seconds). Falls back to wall clock if RPC is slow. */
async function clusterNow(): Promise<number> {
  for (let i = 0; i < 10; i++) {
    try {
      const slot = await connection.getSlot("confirmed");
      const t = await connection.getBlockTime(slot);
      if (t) return t;
    } catch {
      // fall through to retry
    }
    await sleep(500);
  }
  return now();
}

/** Wait until the cluster clock reaches `target` (local validators can lag). */
async function waitUntilCluster(target: number, label: string): Promise<void> {
  let t = await clusterNow();
  if (t >= target) return;
  console.log(`\n[${label}] waiting for cluster time: ${target - t}s`);
  while (t < target) {
    await sleep(3000);
    t = await clusterNow();
  }
}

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
function sha256(s: string): Buffer {
  return createHash("sha256").update(s).digest();
}
function pda(seeds: (Buffer | Uint8Array)[], program: PublicKey): PublicKey {
  return PublicKey.findProgramAddressSync(seeds, program)[0];
}

type Wallet = Keypair;
let connection: Connection;
let wallet: Wallet;

async function send(ix: TransactionInstruction, signers: Wallet[] = [wallet]): Promise<string> {
  const sig = await sendAndConfirmTransaction(connection, new Transaction().add(ix), signers, {
    commitment: "confirmed",
  });
  console.log(`  tx ${sig}`);
  return sig;
}

async function fetchData(address: PublicKey): Promise<Buffer | null> {
  const info = await connection.getAccountInfo(address);
  return info ? info.data : null;
}

function decodeSpec(data: Buffer) {
  return {
    market: new PublicKey(data.subarray(8, 40)).toBase58(),
    resolveAt: Number(data.readBigInt64LE(72)),
    disputeSecs: Number(data.readBigInt64LE(80)),
    state: data[88],
    resolver: new PublicKey(data.subarray(89, 121)).toBase58(),
    resolverBond: data.readBigUInt64LE(121),
  };
}
function decodeAttestation(data: Buffer) {
  return {
    market: new PublicKey(data.subarray(8, 40)).toBase58(),
    reading: Number(data.readBigInt64LE(40)),
    outcome: data[48],
    postedAt: Number(data.readBigInt64LE(81)),
  };
}
function decodePmAmmMarket(data: Buffer) {
  return {
    authority: new PublicKey(data.subarray(8, 40)).toBase58(),
    resolved: data[312] === 1,
    winningSide: data[313],
  };
}

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(`ASSERT FAILED: ${msg}`);
}

interface MarketAddrs {
  marketId: bigint;
  market: PublicKey;
  spec: PublicKey;
  attestation: PublicKey;
  dispute: PublicKey;
  escrow: PublicKey;
  authority: PublicKey;
  yesMint: PublicKey;
  noMint: PublicKey;
  vault: PublicKey;
  yesMetadata: PublicKey;
  noMetadata: PublicKey;
  endTs: bigint;
  resolveAt: bigint;
}

async function createMarket(client: any, label: string): Promise<MarketAddrs> {
  const marketId = BigInt(Date.now());
  const market = client.marketPda(marketId);
  const yesMint = client.yesMint(market);
  const noMint = client.noMint(market);
  const vault = client.marketVault(market);
  const yesMetadata = client.metadataPda(yesMint);
  const noMetadata = client.metadataPda(noMint);
  const spec = pda([Buffer.from("spec"), market.toBuffer()], VERDICT);
  const attestation = pda([Buffer.from("att"), market.toBuffer()], VERDICT);
  const dispute = pda([Buffer.from("dispute"), market.toBuffer()], VERDICT);
  const escrow = pda([Buffer.from("escrow"), market.toBuffer()], VERDICT);
  const authority = pda([Buffer.from("authority")], VERDICT);

  const chainNow = await clusterNow();
  const endTs = BigInt(chainNow + TTL);
  const resolveAt = endTs;
  const specHash = sha256(`verdict-${label}-${marketId}`);
  const name = `E2E ${label}`;

  const data = Buffer.concat([
    disc("create_market"),
    u64le(marketId),
    specHash,
    borshString(name),
    i64le(endTs),
    (() => {
      const b = Buffer.alloc(2);
      b.writeUInt16LE(5000);
      return b;
    })(),
    i64le(resolveAt),
    i64le(BigInt(DISPUTE_SECS)),
    u64le(RESOLVER_BOND),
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
      { pubkey: spec, isSigner: false, isWritable: true },
      { pubkey: USDC, isSigner: false, isWritable: false },
      { pubkey: PM_AMM, isSigner: false, isWritable: false },
      { pubkey: METAPLEX, isSigner: false, isWritable: false },
      { pubkey: TOKEN_PROGRAM_ID, isSigner: false, isWritable: false },
      { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
      { pubkey: SYSVAR_RENT_PUBKEY, isSigner: false, isWritable: false },
    ],
    data,
  });

  console.log(`\n[create] marketId=${marketId} end_ts=${endTs}`);
  await send(ix);

  const specData = await fetchData(spec);
  assert(specData, "spec account exists");
  const decodedSpec = decodeSpec(specData!);
  const marketData = await fetchData(market);
  assert(marketData, "market account exists");
  const m = decodePmAmmMarket(marketData!);
  assert(decodedSpec.state === 0, `spec state Open (got ${decodedSpec.state})`);
  assert(m.authority === authority.toBase58(), "market.authority == Verdict PDA");
  console.log(`  spec.state=Open, market.authority=${m.authority}`);

  return {
    marketId,
    market,
    spec,
    attestation,
    dispute,
    escrow,
    authority,
    yesMint,
    noMint,
    vault,
    yesMetadata,
    noMetadata,
    endTs,
    resolveAt,
  };
}

function buildAttestIx(a: MarketAddrs): TransactionInstruction {
  const evidenceHash = sha256(`evidence-${a.marketId}`);
  const data = Buffer.concat([
    disc("post_attestation"),
    i64le(12345n),
    Buffer.from([1]),
    evidenceHash,
  ]);
  return new TransactionInstruction({
    programId: VERDICT,
    keys: [
      { pubkey: a.market, isSigner: false, isWritable: false },
      { pubkey: a.spec, isSigner: false, isWritable: true },
      { pubkey: a.attestation, isSigner: false, isWritable: true },
      { pubkey: wallet.publicKey, isSigner: true, isWritable: true },
      { pubkey: a.escrow, isSigner: false, isWritable: true },
      { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
    ],
    data,
  });
}

async function expectFailure(ix: TransactionInstruction, label: string): Promise<void> {
  try {
    await send(ix);
  } catch {
    console.log(`  ${label}: rejected as expected`);
    return;
  }
  throw new Error(`${label}: unexpectedly succeeded`);
}

async function postAttestation(a: MarketAddrs): Promise<number> {
  await waitUntilCluster(Number(a.resolveAt) + 1, "attest");
  console.log("[attest] posting outcome=1 (YES)");
  await send(buildAttestIx(a));
  const spec = decodeSpec((await fetchData(a.spec))!);
  const att = decodeAttestation((await fetchData(a.attestation))!);
  assert(spec.state === 1, `spec state Attested (got ${spec.state})`);
  assert(att.outcome === 1, "attestation outcome 1 (YES)");
  console.log(`  spec.state=Attested, posted_at=${att.postedAt}`);
  return att.postedAt;
}

async function finalize(a: MarketAddrs, expectSuccess = true): Promise<void> {
  const ix = new TransactionInstruction({
    programId: VERDICT,
    keys: [
      { pubkey: a.authority, isSigner: false, isWritable: false },
      { pubkey: a.market, isSigner: false, isWritable: true },
      { pubkey: a.spec, isSigner: false, isWritable: true },
      { pubkey: a.attestation, isSigner: false, isWritable: false },
      { pubkey: a.escrow, isSigner: false, isWritable: true },
      { pubkey: wallet.publicKey, isSigner: false, isWritable: true },
      { pubkey: PM_AMM, isSigner: false, isWritable: false },
      { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
    ],
    data: disc("finalize"),
  });
  console.log("[finalize] resolving via pm-AMM CPI");
  try {
    await send(ix);
  } catch (err) {
    if (expectSuccess) throw err;
    console.log("  finalize reverted as expected");
    return;
  }
  if (!expectSuccess) throw new Error("finalize unexpectedly succeeded");

  const spec = decodeSpec((await fetchData(a.spec))!);
  const m = decodePmAmmMarket((await fetchData(a.market))!);
  assert(spec.state === 3, `spec state Finalized (got ${spec.state})`);
  assert(m.resolved, "pm-AMM market resolved");
  assert(m.winningSide === 1, `pm-AMM winning_side YES (got ${m.winningSide})`);
  console.log(`  spec.state=Finalized, resolved=true, winning_side=${m.winningSide}`);
}

async function raiseDispute(a: MarketAddrs): Promise<void> {
  const data = Buffer.concat([disc("dispute"), sha256(`reason-${a.marketId}`)]);
  const ix = new TransactionInstruction({
    programId: VERDICT,
    keys: [
      { pubkey: a.market, isSigner: false, isWritable: false },
      { pubkey: a.spec, isSigner: false, isWritable: true },
      { pubkey: a.attestation, isSigner: false, isWritable: false },
      { pubkey: a.dispute, isSigner: false, isWritable: true },
      { pubkey: wallet.publicKey, isSigner: true, isWritable: true },
      { pubkey: a.escrow, isSigner: false, isWritable: true },
      { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
    ],
    data,
  });
  console.log("[dispute] raising inside the window");
  await send(ix);
  const spec = decodeSpec((await fetchData(a.spec))!);
  assert(spec.state === 2, `spec state Disputed (got ${spec.state})`);
  console.log("  spec.state=Disputed");
}

async function main(): Promise<void> {
  const mode = process.argv[2] ?? "happy";
  wallet = Keypair.fromSecretKey(Uint8Array.from(JSON.parse(readFileSync(WALLET_PATH, "utf8"))));
  connection = new Connection(RPC, "confirmed");
  const client = PmAmmClient.readOnly(connection, PM_AMM, USDC);

  console.log(`RPC ${RPC}`);
  console.log(`payer ${wallet.publicKey.toBase58()}`);
  console.log(`mode ${mode}`);

  if (mode === "happy") {
    const a = await createMarket(client, "happy");
    const postedAt = await postAttestation(a);
    await waitUntilCluster(postedAt + DISPUTE_SECS + 1, "finalize");
    await finalize(a, true);
    console.log("\nHAPPY PATH OK");
  } else if (mode === "dispute") {
    const a = await createMarket(client, "dispute");
    await postAttestation(a);
    await raiseDispute(a);
    await finalize(a, false);
    const spec = decodeSpec((await fetchData(a.spec))!);
    assert(spec.state === 2, "spec stays Disputed");
    console.log("\nDISPUTE PATH OK (finalize blocked)");
  } else if (mode === "liquidity") {
    const a = await createMarket(client, "liquidity");
    const pdaAta = getAssociatedTokenAddressSync(USDC, a.authority, true);
    const walletAta = getAssociatedTokenAddressSync(USDC, wallet.publicKey);
    const amount = 50_000_000n; // 50 mUSDC

    let existing = 0n;
    try {
      existing = BigInt((await connection.getTokenAccountBalance(pdaAta)).value.amount);
    } catch {
      existing = 0n;
    }
    const topUp = amount > existing ? amount - existing : 0n;
    const bal = await connection.getTokenAccountBalance(walletAta);
    console.log(
      `\n[liquidity] wallet mUSDC ${bal.value.uiAmountString}, PDA ATA ${pdaAta.toBase58()} (${existing} already)`
    );
    if (BigInt(bal.value.amount) < topUp) {
      throw new Error("not enough mUSDC on the payer; use the pm-AMM faucet first");
    }

    const setup = new Transaction().add(
      createAssociatedTokenAccountIdempotentInstruction(
        wallet.publicKey,
        pdaAta,
        a.authority,
        USDC
      )
    );
    if (topUp > 0n) {
      setup.add(createTransferInstruction(walletAta, pdaAta, wallet.publicKey, Number(topUp)));
    }
    const setupSig = await sendAndConfirmTransaction(connection, setup, [wallet], {
      commitment: "confirmed",
    });
    console.log(`  funded PDA ATA: ${setupSig}`);

    const lpPosition = pda(
      [Buffer.from("lp"), a.market.toBuffer(), a.authority.toBuffer()],
      PM_AMM
    );
    const data = Buffer.concat([disc("deposit_liquidity"), u64le(amount)]);
    const ix = new TransactionInstruction({
      programId: VERDICT,
      keys: [
        { pubkey: wallet.publicKey, isSigner: true, isWritable: true },
        { pubkey: a.authority, isSigner: false, isWritable: true },
        { pubkey: a.market, isSigner: false, isWritable: true },
        { pubkey: a.spec, isSigner: false, isWritable: false },
        { pubkey: USDC, isSigner: false, isWritable: false },
        { pubkey: a.vault, isSigner: false, isWritable: true },
        { pubkey: pdaAta, isSigner: false, isWritable: true },
        { pubkey: lpPosition, isSigner: false, isWritable: true },
        { pubkey: PM_AMM, isSigner: false, isWritable: false },
        { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
        { pubkey: TOKEN_PROGRAM_ID, isSigner: false, isWritable: false },
      ],
      data,
    });
    console.log("[liquidity] depositing 50 mUSDC via the PDA");
    const depositSig = await sendAndConfirmTransaction(
      connection,
      new Transaction().add(ComputeBudgetProgram.setComputeUnitLimit({ units: 900_000 }), ix),
      [wallet],
      { commitment: "confirmed" }
    );
    console.log(`  tx ${depositSig}`);

    const m: any = await client.fetchMarket(a.market);
    const lp: any = await client.fetchLpPosition(a.market, a.authority);
    const lZero = BigInt(m.lZero?.toString?.() ?? m.lZero ?? 0);
    const shares = BigInt(lp?.shares?.toString?.() ?? lp?.shares ?? 0);
    console.log(`  market lZero=${lZero} reserveYes=${m.reserveYes} reserveNo=${m.reserveNo}`);
    console.log(`  lp shares=${shares}`);
    assert(lZero > 0n, "market has L0 after the deposit");
    assert(shares > 0n, "PDA owns LP shares");
    console.log("\nLIQUIDITY PATH OK");
  } else if (mode === "negative") {
    const a = await createMarket(client, "negative");
    console.log("\n[negative] attestation before resolve_at");
    await expectFailure(buildAttestIx(a), "attest-before-resolve");
    await postAttestation(a);
    console.log("\n[negative] double attestation");
    await expectFailure(buildAttestIx(a), "double-attest");
    console.log("\n[negative] finalize inside the dispute window");
    await finalize(a, false);
    console.log("\nNEGATIVE PATH OK");
  } else {
    throw new Error(`unknown mode: ${mode}`);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
