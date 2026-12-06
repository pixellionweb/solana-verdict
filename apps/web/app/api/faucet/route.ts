import { NextResponse } from "next/server";
import {
  Connection,
  Keypair,
  PublicKey,
  Transaction,
  sendAndConfirmTransaction,
} from "@solana/web3.js";
import {
  createAssociatedTokenAccountIdempotentInstruction,
  createTransferInstruction,
  getAssociatedTokenAddressSync,
} from "@solana/spl-token";
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { resolve } from "node:path";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

const RPC = process.env.SOLANA_RPC_URL ?? "https://api.devnet.solana.com";
const MINT = new PublicKey("3WQ8hCqTNwjrh8WzE2XyoZoUrd1miPcwWfMkmFPUMEWZ");
const WALLET_PATH =
  process.env.ANCHOR_WALLET ?? resolve(homedir(), ".config/solana/id.json");
const DRIP = 100_000_000n; // 100 mUSDC
const MIN_BALANCE = 10_000_000n; // skip if the burner already has >= 10
const seen = new Map<string, number>();

function loadPayer(): Keypair | null {
  let walletJson: string | null = null;
  if (process.env.SPONSOR_SECRET) {
    walletJson = process.env.SPONSOR_SECRET.trim();
  } else if (existsSync(WALLET_PATH)) {
    walletJson = readFileSync(WALLET_PATH, "utf8");
  }
  if (!walletJson) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(walletJson);
    if (typeof parsed === "string") parsed = JSON.parse(parsed);
  } catch {
    return null;
  }
  try {
    return Keypair.fromSecretKey(Uint8Array.from(parsed as number[]));
  } catch {
    return null;
  }
}

/**
 * mUSDC faucet fallback. The external pm-AMM faucet has a daily cap; this route
 * transfers a small amount from the sponsor's token account so a new burner can
 * create a market and trade even when that cap is hit.
 */
export async function POST(req: Request) {
  try {
    const body = (await req.json()) as { wallet?: string; address?: string };
    const raw = body.wallet ?? body.address;
    if (!raw) {
      return NextResponse.json({ ok: false, error: "wallet required" }, { status: 400 });
    }
    let owner: PublicKey;
    try {
      owner = new PublicKey(raw);
    } catch {
      return NextResponse.json({ ok: false, error: "invalid wallet address" }, { status: 400 });
    }

    const payer = loadPayer();
    if (!payer) {
      return NextResponse.json(
        { ok: false, error: "faucet is not configured on this deployment" },
        { status: 503 }
      );
    }

    const connection = new Connection(RPC, "confirmed");
    const source = getAssociatedTokenAddressSync(MINT, payer.publicKey);
    const dest = getAssociatedTokenAddressSync(MINT, owner);

    const balance = await connection
      .getTokenAccountBalance(dest)
      .then((b) => BigInt(b.value.amount))
      .catch(() => 0n);
    if (balance >= MIN_BALANCE) {
      return NextResponse.json({ ok: true, skipped: true, amount: 0 });
    }

    const key = owner.toBase58();
    if (Date.now() - (seen.get(key) ?? 0) < 60_000) {
      return NextResponse.json({ ok: true, skipped: true, amount: 0 });
    }
    seen.set(key, Date.now());

    const sourceBalance = await connection
      .getTokenAccountBalance(source)
      .then((b) => BigInt(b.value.amount))
      .catch(() => 0n);
    if (sourceBalance < DRIP) {
      return NextResponse.json(
        { ok: false, error: "mUSDC faucet is empty — try the pm-AMM faucet later" },
        { status: 503 }
      );
    }

    const tx = new Transaction().add(
      createAssociatedTokenAccountIdempotentInstruction(payer.publicKey, dest, owner, MINT),
      createTransferInstruction(source, dest, payer.publicKey, DRIP)
    );
    const signature = await sendAndConfirmTransaction(connection, tx, [payer], {
      commitment: "confirmed",
    });

    return NextResponse.json({ ok: true, signature, amount: 100 });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : String(err) },
      { status: 500 }
    );
  }
}
