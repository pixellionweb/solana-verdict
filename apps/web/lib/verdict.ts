import {
  Connection,
  PublicKey,
  SystemProgram,
  SYSVAR_RENT_PUBKEY,
  TransactionInstruction,
} from "@solana/web3.js";
import {
  ASSOCIATED_TOKEN_PROGRAM_ID,
  COLLATERAL_MINT,
  METAPLEX_PROGRAM_ID,
  PM_AMM_PROGRAM_ID,
  TOKEN_PROGRAM_ID,
  VERDICT_PROGRAM_ID,
} from "./constants";

// Anchor discriminators (sha256("global:<ix>")[0..8], sha256("account:<name>")[0..8]).
const CREATE_MARKET = [103, 226, 97, 235, 200, 188, 251, 254];
const POST_ATTESTATION = [12, 75, 255, 83, 59, 171, 141, 27];
const DISPUTE = [216, 92, 128, 146, 202, 85, 135, 73];
const FINALIZE = [171, 61, 218, 56, 127, 115, 12, 217];
const DEPOSIT_LIQUIDITY = [245, 99, 59, 25, 151, 71, 233, 249];
const SPEC_DISC = new Uint8Array([78, 27, 36, 210, 131, 142, 91, 144]);
const ATTESTATION_DISC = new Uint8Array([152, 125, 183, 86, 36, 146, 121, 73]);

export const SpecState = {
  Open: 0,
  Attested: 1,
  Disputed: 2,
  Finalized: 3,
  Void: 4,
} as const;

export const STATE_LABEL: Record<number, string> = {
  0: "Open",
  1: "Attested",
  2: "Disputed",
  3: "Finalized",
  4: "Void",
};

export function u64le(value: bigint): Buffer {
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
const buf32 = (value: Uint8Array): Buffer => Buffer.from(value);

export const authorityPda = (): PublicKey =>
  PublicKey.findProgramAddressSync([Buffer.from("authority")], VERDICT_PROGRAM_ID)[0];

export const specPda = (market: PublicKey): PublicKey =>
  PublicKey.findProgramAddressSync([Buffer.from("spec"), market.toBuffer()], VERDICT_PROGRAM_ID)[0];

export const attestationPda = (market: PublicKey): PublicKey =>
  PublicKey.findProgramAddressSync([Buffer.from("att"), market.toBuffer()], VERDICT_PROGRAM_ID)[0];

export const disputePda = (market: PublicKey): PublicKey =>
  PublicKey.findProgramAddressSync([Buffer.from("dispute"), market.toBuffer()], VERDICT_PROGRAM_ID)[0];

export const escrowPda = (market: PublicKey): PublicKey =>
  PublicKey.findProgramAddressSync([Buffer.from("escrow"), market.toBuffer()], VERDICT_PROGRAM_ID)[0];

export const marketPda = (marketId: bigint): PublicKey =>
  PublicKey.findProgramAddressSync([Buffer.from("market"), u64le(marketId)], PM_AMM_PROGRAM_ID)[0];

export const yesMintPda = (market: PublicKey): PublicKey =>
  PublicKey.findProgramAddressSync([Buffer.from("yes_mint"), market.toBuffer()], PM_AMM_PROGRAM_ID)[0];

export const noMintPda = (market: PublicKey): PublicKey =>
  PublicKey.findProgramAddressSync([Buffer.from("no_mint"), market.toBuffer()], PM_AMM_PROGRAM_ID)[0];

export const vaultPda = (market: PublicKey): PublicKey =>
  PublicKey.findProgramAddressSync([Buffer.from("vault"), market.toBuffer()], PM_AMM_PROGRAM_ID)[0];

export const metadataPda = (mint: PublicKey): PublicKey =>
  PublicKey.findProgramAddressSync(
    [Buffer.from("metadata"), METAPLEX_PROGRAM_ID.toBuffer(), mint.toBuffer()],
    METAPLEX_PROGRAM_ID
  )[0];

export const lpPositionPda = (market: PublicKey): PublicKey =>
  PublicKey.findProgramAddressSync(
    [Buffer.from("lp"), market.toBuffer(), authorityPda().toBuffer()],
    PM_AMM_PROGRAM_ID
  )[0];

export const pdaAta = (owner: PublicKey = authorityPda()): PublicKey =>
  PublicKey.findProgramAddressSync(
    [owner.toBuffer(), TOKEN_PROGRAM_ID.toBuffer(), COLLATERAL_MINT.toBuffer()],
    ASSOCIATED_TOKEN_PROGRAM_ID
  )[0];

export interface OnchainSpec {
  address: PublicKey;
  market: PublicKey;
  specHash: string;
  resolveAt: number;
  disputeSecs: number;
  state: number;
  resolver: PublicKey;
  bond: bigint;
}

export function decodeSpec(address: PublicKey, data: Uint8Array): OnchainSpec {
  const d = Buffer.from(data);
  return {
    address,
    market: new PublicKey(d.subarray(8, 40)),
    specHash: d.subarray(40, 72).toString("hex"),
    resolveAt: Number(d.readBigInt64LE(72)),
    disputeSecs: Number(d.readBigInt64LE(80)),
    state: d[88],
    resolver: new PublicKey(d.subarray(89, 121)),
    bond: d.readBigUInt64LE(121),
  };
}

export async function scanSpecs(connection: Connection): Promise<OnchainSpec[]> {
  const accounts = await connection.getProgramAccounts(VERDICT_PROGRAM_ID);
  return accounts
    .filter(
      ({ account }) =>
        account.data.length === 130 &&
        Buffer.from(account.data.subarray(0, 8)).equals(Buffer.from(SPEC_DISC))
    )
    .map(({ pubkey, account }) => decodeSpec(pubkey, account.data));
}

export interface OnchainAttestation {
  address: PublicKey;
  market: PublicKey;
  reading: number;
  outcome: number;
  evidenceHash: string;
  postedAt: number;
  signer: PublicKey;
}

export async function fetchAttestation(
  connection: Connection,
  market: PublicKey
): Promise<OnchainAttestation | null> {
  const address = attestationPda(market);
  const info = await connection.getAccountInfo(address);
  if (!info || info.data.length < 122) return null;
  const d = info.data;
  if (!Buffer.from(d.subarray(0, 8)).equals(Buffer.from(ATTESTATION_DISC))) return null;
  return {
    address,
    market: new PublicKey(d.subarray(8, 40)),
    reading: Number(d.readBigInt64LE(40)),
    outcome: d[48],
    evidenceHash: d.subarray(49, 81).toString("hex"),
    postedAt: Number(d.readBigInt64LE(81)),
    signer: new PublicKey(d.subarray(89, 121)),
  };
}

export function createMarketIx(p: {
  payer: PublicKey;
  marketId: bigint;
  specHash: Uint8Array;
  name: string;
  endTs: bigint;
  initialPriceBps: number;
  resolveAt: bigint;
  disputeSecs: bigint;
  resolverBond: bigint;
  market: PublicKey;
  yesMint: PublicKey;
  noMint: PublicKey;
  vault: PublicKey;
  yesMetadata: PublicKey;
  noMetadata: PublicKey;
  spec: PublicKey;
}): TransactionInstruction {
  const price = Buffer.alloc(2);
  price.writeUInt16LE(p.initialPriceBps);
  const data = Buffer.concat([
    Buffer.from(CREATE_MARKET),
    u64le(p.marketId),
    buf32(p.specHash),
    borshString(p.name),
    i64le(p.endTs),
    price,
    i64le(p.resolveAt),
    i64le(p.disputeSecs),
    u64le(p.resolverBond),
  ]);
  return new TransactionInstruction({
    programId: VERDICT_PROGRAM_ID,
    keys: [
      { pubkey: p.payer, isSigner: true, isWritable: true },
      { pubkey: authorityPda(), isSigner: false, isWritable: true },
      { pubkey: p.market, isSigner: false, isWritable: true },
      { pubkey: p.yesMint, isSigner: false, isWritable: true },
      { pubkey: p.noMint, isSigner: false, isWritable: true },
      { pubkey: p.vault, isSigner: false, isWritable: true },
      { pubkey: p.yesMetadata, isSigner: false, isWritable: true },
      { pubkey: p.noMetadata, isSigner: false, isWritable: true },
      { pubkey: p.spec, isSigner: false, isWritable: true },
      { pubkey: COLLATERAL_MINT, isSigner: false, isWritable: false },
      { pubkey: PM_AMM_PROGRAM_ID, isSigner: false, isWritable: false },
      { pubkey: METAPLEX_PROGRAM_ID, isSigner: false, isWritable: false },
      { pubkey: TOKEN_PROGRAM_ID, isSigner: false, isWritable: false },
      { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
      { pubkey: SYSVAR_RENT_PUBKEY, isSigner: false, isWritable: false },
    ],
    data,
  });
}

export function depositLiquidityIx(p: {
  payer: PublicKey;
  market: PublicKey;
  spec: PublicKey;
  vault: PublicKey;
  userCollateral: PublicKey;
  lpPosition: PublicKey;
  amount: bigint;
}): TransactionInstruction {
  return new TransactionInstruction({
    programId: VERDICT_PROGRAM_ID,
    keys: [
      { pubkey: p.payer, isSigner: true, isWritable: true },
      { pubkey: authorityPda(), isSigner: false, isWritable: true },
      { pubkey: p.market, isSigner: false, isWritable: true },
      { pubkey: p.spec, isSigner: false, isWritable: false },
      { pubkey: COLLATERAL_MINT, isSigner: false, isWritable: false },
      { pubkey: p.vault, isSigner: false, isWritable: true },
      { pubkey: p.userCollateral, isSigner: false, isWritable: true },
      { pubkey: p.lpPosition, isSigner: false, isWritable: true },
      { pubkey: PM_AMM_PROGRAM_ID, isSigner: false, isWritable: false },
      { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
      { pubkey: TOKEN_PROGRAM_ID, isSigner: false, isWritable: false },
    ],
    data: Buffer.concat([Buffer.from(DEPOSIT_LIQUIDITY), u64le(p.amount)]),
  });
}

export function postAttestationIx(p: {
  market: PublicKey;
  spec: PublicKey;
  resolver: PublicKey;
  reading: bigint;
  outcome: number;
  evidenceHash: Uint8Array;
}): TransactionInstruction {
  return new TransactionInstruction({
    programId: VERDICT_PROGRAM_ID,
    keys: [
      { pubkey: p.market, isSigner: false, isWritable: false },
      { pubkey: p.spec, isSigner: false, isWritable: true },
      { pubkey: attestationPda(p.market), isSigner: false, isWritable: true },
      { pubkey: p.resolver, isSigner: true, isWritable: true },
      { pubkey: escrowPda(p.market), isSigner: false, isWritable: true },
      { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
    ],
    data: Buffer.concat([
      Buffer.from(POST_ATTESTATION),
      i64le(p.reading),
      Buffer.from([p.outcome]),
      buf32(p.evidenceHash),
    ]),
  });
}

export function disputeIx(p: {
  market: PublicKey;
  spec: PublicKey;
  disputer: PublicKey;
  reasonHash: Uint8Array;
}): TransactionInstruction {
  return new TransactionInstruction({
    programId: VERDICT_PROGRAM_ID,
    keys: [
      { pubkey: p.market, isSigner: false, isWritable: false },
      { pubkey: p.spec, isSigner: false, isWritable: true },
      { pubkey: attestationPda(p.market), isSigner: false, isWritable: false },
      { pubkey: disputePda(p.market), isSigner: false, isWritable: true },
      { pubkey: p.disputer, isSigner: true, isWritable: true },
      { pubkey: escrowPda(p.market), isSigner: false, isWritable: true },
      { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
    ],
    data: Buffer.concat([Buffer.from(DISPUTE), buf32(p.reasonHash)]),
  });
}

export function finalizeIx(p: {
  market: PublicKey;
  spec: PublicKey;
  resolver: PublicKey;
}): TransactionInstruction {
  return new TransactionInstruction({
    programId: VERDICT_PROGRAM_ID,
    keys: [
      { pubkey: authorityPda(), isSigner: false, isWritable: false },
      { pubkey: p.market, isSigner: false, isWritable: true },
      { pubkey: p.spec, isSigner: false, isWritable: true },
      { pubkey: attestationPda(p.market), isSigner: false, isWritable: false },
      { pubkey: escrowPda(p.market), isSigner: false, isWritable: true },
      { pubkey: p.resolver, isSigner: false, isWritable: true },
      { pubkey: PM_AMM_PROGRAM_ID, isSigner: false, isWritable: false },
      { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
    ],
    data: Buffer.from(FINALIZE),
  });
}
