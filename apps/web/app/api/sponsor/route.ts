import { NextResponse } from "next/server";
import {
  Connection,
  Keypair,
  LAMPORTS_PER_SOL,
  PublicKey,
  SystemProgram,
  Transaction,
  sendAndConfirmTransaction,
} from "@solana/web3.js";
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { resolve } from "node:path";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const RPC = process.env.SOLANA_RPC_URL ?? "https://api.devnet.solana.com";
const WALLET_PATH =
  process.env.ANCHOR_WALLET ?? resolve(homedir(), ".config/solana/id.json");
const DRIP_LAMPORTS = 0.15 * LAMPORTS_PER_SOL;
const seen = new Map<string, number>();

/**
 * Devnet-only sponsor: funds a fresh burner with a little SOL so a visitor can
 * trade without buying anything. The key stays server-side.
 */
export async function POST(req: Request) {
  try {
    const body = (await req.json()) as { address?: string };
    if (!body.address) {
      return NextResponse.json({ ok: false, error: "address required" }, { status: 400 });
    }
    const recipient = new PublicKey(body.address);
    const key = recipient.toBase58();
    const last = seen.get(key) ?? 0;
    if (Date.now() - last < 10 * 60 * 1000) {
      return NextResponse.json({ ok: true, skipped: "rate-limited" });
    }

    // Vercel has no wallet file: the secret can be provided as JSON.
    let walletJson: string;
    if (process.env.SPONSOR_SECRET) {
      walletJson = process.env.SPONSOR_SECRET.trim();
    } else if (existsSync(WALLET_PATH)) {
      walletJson = readFileSync(WALLET_PATH, "utf8");
    } else {
      return NextResponse.json(
        {
          ok: false,
          error:
            "SPONSOR_SECRET is not configured on this deployment. Add it in Vercel → Project → Settings → Environment Variables (Production), then redeploy.",
        },
        { status: 503 }
      );
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(walletJson);
      // Tolerate an accidentally double-encoded value (a JSON string of JSON).
      if (typeof parsed === "string") parsed = JSON.parse(parsed);
    } catch {
      return NextResponse.json(
        { ok: false, error: "SPONSOR_SECRET is not a valid JSON keypair array" },
        { status: 500 }
      );
    }
    const payer = Keypair.fromSecretKey(Uint8Array.from(parsed as number[]));
    const connection = new Connection(RPC, "confirmed");

    const payerBalance = await connection.getBalance(payer.publicKey);
    if (payerBalance < 0.2 * LAMPORTS_PER_SOL) {
      return NextResponse.json(
        { ok: false, error: "sponsor wallet is low on SOL" },
        { status: 503 }
      );
    }
    const targetBalance = await connection.getBalance(recipient);
    if (targetBalance >= DRIP_LAMPORTS) {
      return NextResponse.json({ ok: true, skipped: "already funded" });
    }

    seen.set(key, Date.now());
    const tx = new Transaction().add(
      SystemProgram.transfer({
        fromPubkey: payer.publicKey,
        toPubkey: recipient,
        lamports: DRIP_LAMPORTS,
      })
    );
    const signature = await sendAndConfirmTransaction(connection, tx, [payer], {
      commitment: "confirmed",
    });
    return NextResponse.json({ ok: true, signature, lamports: DRIP_LAMPORTS });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : String(err) },
      { status: 400 }
    );
  }
}
