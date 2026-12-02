/**
 * Verdict keeper.
 *
 * Loop:
 *  1. scan the Verdict program for `Spec` accounts;
 *  2. match each spec_hash with a local spec file in `specs/`;
 *  3. when `resolve_at` passes, read the metric, save the raw evidence,
 *     sign the attestation, and post it on-chain;
 *  4. when the dispute window closes, finalize the market through Verdict's
 *     `finalize` (which CPIs into pm-AMM as the authority PDA).
 *
 * The keeper never trusts its own reading: the verifier recomputes it from the
 * raw bytes it stores under `evidence/<sha256>.json`.
 */
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  ComputeBudgetProgram,
  Connection,
  Keypair,
  PublicKey,
  SystemProgram,
  Transaction,
  TransactionInstruction,
  sendAndConfirmTransaction,
} from "@solana/web3.js";
import {
  applyRule,
  getAdapter,
  hashEvidence,
  hashSpec,
  parseSpec,
  readingFromValue,
  signAttestation,
  type AttestationPayload,
  type Spec,
} from "@verdict/core";

const RPC = process.env.SOLANA_RPC_URL ?? "https://api.devnet.solana.com";
const VERDICT = new PublicKey(
  process.env.VERDICT_PROGRAM_ID ?? "9c8wiNWDMW6QQeq5W2JBroWwy2TtpnVdCo8iJ8ZQzszJ"
);
const PM_AMM = new PublicKey(
  process.env.PM_AMM_PROGRAM_ID ?? "GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y"
);
const WALLET_PATH =
  process.env.RESOLVER_KEYPAIR ??
  process.env.ANCHOR_WALLET ??
  resolve(homedir(), ".config/solana/id.json");
// Default paths are repo-relative, not CWD-relative: `pnpm --filter` runs the
// keeper from keeper/, while the registry and evidence live at the repo root.
const REPO_ROOT = resolve(fileURLToPath(new URL("../..", import.meta.url)));
const SPECS_DIR = resolve(process.env.VERDICT_SPECS_DIR ?? join(REPO_ROOT, "specs"));
const EVIDENCE_DIR = resolve(process.env.VERDICT_EVIDENCE_DIR ?? join(REPO_ROOT, "evidence"));
const POLL_SECS = Number(process.env.KEEPER_POLL_SECS ?? 15);

const SPEC_LEN = 130;
const SPEC_DISC = createHash("sha256").update("account:Spec").digest().subarray(0, 8);
const ATTESTATION_DISC = createHash("sha256")
  .update("account:Attestation")
  .digest()
  .subarray(0, 8);

let connection: Connection;
let wallet: Keypair;
const warnedUnknown = new Set<string>();

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const now = () => Math.floor(Date.now() / 1000);

function disc(name: string): Buffer {
  return createHash("sha256").update(`global:${name}`).digest().subarray(0, 8);
}
function i64le(v: number): Buffer {
  const b = Buffer.alloc(8);
  b.writeBigInt64LE(BigInt(v));
  return b;
}
function u64hex(hex: string): Buffer {
  return Buffer.from(hex, "hex");
}
function pda(seeds: (Buffer | Uint8Array)[], program: PublicKey = VERDICT): PublicKey {
  return PublicKey.findProgramAddressSync(seeds, program)[0];
}
function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

async function clusterNow(): Promise<number> {
  try {
    const slot = await connection.getSlot("confirmed");
    const t = await connection.getBlockTime(slot);
    if (t) return t;
  } catch {
    // fall back to wall clock
  }
  return now();
}

interface OnchainSpec {
  address: PublicKey;
  market: PublicKey;
  specHash: string;
  resolveAt: number;
  disputeSecs: number;
  state: number; // 0 Open, 1 Attested, 2 Disputed, 3 Finalized, 4 Void
  resolver: PublicKey;
  bond: bigint;
}

interface OnchainAttestation {
  market: PublicKey;
  reading: number;
  outcome: number;
  evidenceHash: string;
  postedAt: number;
}

function decodeSpec(address: PublicKey, data: Buffer): OnchainSpec {
  return {
    address,
    market: new PublicKey(data.subarray(8, 40)),
    specHash: data.subarray(40, 72).toString("hex"),
    resolveAt: Number(data.readBigInt64LE(72)),
    disputeSecs: Number(data.readBigInt64LE(80)),
    state: data[88],
    resolver: new PublicKey(data.subarray(89, 121)),
    bond: data.readBigUInt64LE(121),
  };
}

function decodeAttestation(data: Buffer): OnchainAttestation {
  return {
    market: new PublicKey(data.subarray(8, 40)),
    reading: Number(data.readBigInt64LE(40)),
    outcome: data[48],
    evidenceHash: data.subarray(49, 81).toString("hex"),
    postedAt: Number(data.readBigInt64LE(81)),
  };
}

function loadRegistry(): Map<string, Spec> {
  const registry = new Map<string, Spec>();
  let files: string[] = [];
  try {
    files = readdirSync(SPECS_DIR).filter((f) => f.endsWith(".json"));
  } catch {
    return registry;
  }
  for (const file of files) {
    try {
      const spec = parseSpec(JSON.parse(readFileSync(join(SPECS_DIR, file), "utf8")));
      registry.set(hashSpec(spec), spec);
    } catch (err) {
      console.error(`[keeper] bad spec ${file}: ${errorMessage(err)}`);
    }
  }
  return registry;
}

async function scanSpecs(): Promise<OnchainSpec[]> {
  const accounts = await connection.getProgramAccounts(VERDICT);
  return accounts
    .filter(
      ({ account }) =>
        account.data.length === SPEC_LEN && account.data.subarray(0, 8).equals(SPEC_DISC)
    )
    .map(({ pubkey, account }) => decodeSpec(pubkey, account.data as Buffer));
}

async function fetchAttestation(market: PublicKey): Promise<OnchainAttestation | null> {
  const address = pda([Buffer.from("att"), market.toBuffer()]);
  const info = await connection.getAccountInfo(address);
  if (!info || info.data.length < 122) return null;
  if (!info.data.subarray(0, 8).equals(ATTESTATION_DISC)) return null;
  return decodeAttestation(info.data);
}

async function sendIx(ix: TransactionInstruction, units = 400_000): Promise<string> {
  const tx = new Transaction().add(
    ComputeBudgetProgram.setComputeUnitLimit({ units }),
    ix
  );
  return sendAndConfirmTransaction(connection, tx, [wallet], { commitment: "confirmed" });
}

async function attest(specAccount: OnchainSpec, spec: Spec): Promise<void> {
  console.log(`[keeper] attesting market ${specAccount.market.toBase58()}`);
  const readingResult = await getAdapter(spec.source.kind).read(spec);
  const evidenceHash = hashEvidence(readingResult.raw);
  const reading = readingFromValue(readingResult.value);
  const outcome = applyRule(reading, spec.rule);
  const postedAt = await clusterNow();

  const payload: AttestationPayload = {
    market: specAccount.market.toBase58(),
    specHash: specAccount.specHash,
    reading,
    outcome,
    evidenceHash,
    postedAt,
  };
  const privateKeyHex = Buffer.from(wallet.secretKey).subarray(0, 32).toString("hex");
  const signature = await signAttestation(payload, privateKeyHex);

  mkdirSync(EVIDENCE_DIR, { recursive: true });
  writeFileSync(join(EVIDENCE_DIR, `${evidenceHash}.json`), Buffer.from(readingResult.raw));
  writeFileSync(
    join(EVIDENCE_DIR, `${evidenceHash}.attestation.json`),
    JSON.stringify(
      {
        expectedSpecHash: specAccount.specHash,
        payload,
        signature,
        resolverPublicKey: Buffer.from(wallet.publicKey.toBytes()).toString("hex"),
      },
      null,
      2
    ) + "\n"
  );

  const data = Buffer.concat([
    disc("post_attestation"),
    i64le(reading),
    Buffer.from([outcome]),
    u64hex(evidenceHash),
  ]);
  const ix = new TransactionInstruction({
    programId: VERDICT,
    keys: [
      { pubkey: specAccount.market, isSigner: false, isWritable: false },
      { pubkey: specAccount.address, isSigner: false, isWritable: true },
      {
        pubkey: pda([Buffer.from("att"), specAccount.market.toBuffer()]),
        isSigner: false,
        isWritable: true,
      },
      { pubkey: wallet.publicKey, isSigner: true, isWritable: true },
      {
        pubkey: pda([Buffer.from("escrow"), specAccount.market.toBuffer()]),
        isSigner: false,
        isWritable: true,
      },
      { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
    ],
    data,
  });
  const signatureTx = await sendIx(ix);
  console.log(
    `[keeper] attested market ${specAccount.market.toBase58()}: reading=${reading} outcome=${outcome} tx=${signatureTx}`
  );
}

async function finalize(specAccount: OnchainSpec): Promise<void> {
  console.log(`[keeper] finalizing market ${specAccount.market.toBase58()}`);
  const ix = new TransactionInstruction({
    programId: VERDICT,
    keys: [
      { pubkey: pda([Buffer.from("authority")]), isSigner: false, isWritable: false },
      { pubkey: specAccount.market, isSigner: false, isWritable: true },
      { pubkey: specAccount.address, isSigner: false, isWritable: true },
      {
        pubkey: pda([Buffer.from("att"), specAccount.market.toBuffer()]),
        isSigner: false,
        isWritable: false,
      },
      {
        pubkey: pda([Buffer.from("escrow"), specAccount.market.toBuffer()]),
        isSigner: false,
        isWritable: true,
      },
      { pubkey: wallet.publicKey, isSigner: false, isWritable: true },
      { pubkey: PM_AMM, isSigner: false, isWritable: false },
      { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
    ],
    data: disc("finalize"),
  });
  const signatureTx = await sendIx(ix);
  console.log(`[keeper] finalized market ${specAccount.market.toBase58()} tx=${signatureTx}`);
}

async function tick(): Promise<void> {
  const registry = loadRegistry();
  const specs = await scanSpecs();
  const chainNow = await clusterNow();

  for (const specAccount of specs) {
    // Only markets whose spec we can verify locally: never finalize a market
    // we do not own the rule for.
    const spec = registry.get(specAccount.specHash);
    if (!spec) {
      if (
        specAccount.state === 0 &&
        chainNow >= specAccount.resolveAt &&
        !warnedUnknown.has(specAccount.specHash)
      ) {
        warnedUnknown.add(specAccount.specHash);
        console.log(
          `[keeper] no spec file for ${specAccount.specHash.slice(0, 8)}… ` +
            `(market ${specAccount.market.toBase58()})`
        );
      }
      continue;
    }
    try {
      if (specAccount.state === 0 && chainNow >= specAccount.resolveAt) {
        await attest(specAccount, spec);
      } else if (specAccount.state === 1) {
        const attestation = await fetchAttestation(specAccount.market);
        if (attestation && chainNow >= attestation.postedAt + specAccount.disputeSecs) {
          await finalize(specAccount);
        }
      }
    } catch (err) {
      console.error(
        `[keeper] market ${specAccount.market.toBase58()}: ${errorMessage(err)}`
      );
    }
  }
}

async function main(): Promise<void> {
  wallet = Keypair.fromSecretKey(
    Uint8Array.from(JSON.parse(readFileSync(WALLET_PATH, "utf8")))
  );
  connection = new Connection(RPC, "confirmed");
  console.log(
    `[keeper] rpc=${RPC} wallet=${wallet.publicKey.toBase58()} poll=${POLL_SECS}s specs=${SPECS_DIR}`
  );
  for (;;) {
    try {
      await tick();
    } catch (err) {
      console.error(`[keeper] tick failed: ${errorMessage(err)}`);
    }
    await sleep(POLL_SECS * 1000);
  }
}

void main();
