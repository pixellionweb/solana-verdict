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
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { resolve } from "node:path";

export const runtime = "nodejs";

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
    const walletJson = process.env.SPONSOR_SECRET ?? readFileSync(WALLET_PATH, "utf8");
    const payer = Keypair.fromSecretKey(Uint8Array.from(JSON.parse(walletJson)));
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
