import { NextResponse } from "next/server";
import { Connection } from "@solana/web3.js";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const DEVNET_GENESIS = "EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG";
const MAINNET_GENESIS = "5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d";

/**
 * Deployment diagnostics: never returns secrets, only whether they exist and
 * which cluster the server RPC points at. Useful right after a Vercel deploy.
 */
export async function GET() {
  const rpc = process.env.SOLANA_RPC_URL ?? "https://api.devnet.solana.com";
  let genesis: string | null = null;
  try {
    const connection = new Connection(rpc, "confirmed");
    genesis = await connection.getGenesisHash();
  } catch {
    genesis = null;
  }

  let rpcHost = "invalid";
  try {
    rpcHost = new URL(rpc).hostname;
  } catch {
    // keep "invalid"
  }

  const sponsorSecret = Boolean(process.env.SPONSOR_SECRET);
  const anchorWalletFile = Boolean(process.env.ANCHOR_WALLET);

  // Lengths only, never values: tells an operator whether Vercel actually
  // injected each variable into this deployment.
  const relevant = [
    "SOLANA_RPC_URL",
    "SPONSOR_SECRET",
    "PYTH_API_KEY",
    "NEXT_PUBLIC_SOLANA_RPC_URL",
    "NEXT_PUBLIC_VERDICT_PROGRAM_ID",
  ];
  const envLengths = Object.fromEntries(
    relevant.map((key) => [key, process.env[key] ? process.env[key]!.length : 0])
  );

  return NextResponse.json({
    ok: genesis !== null,
    rpcHost,
    cluster:
      genesis === DEVNET_GENESIS
        ? "devnet"
        : genesis === MAINNET_GENESIS
          ? "mainnet"
          : genesis
            ? "unknown"
            : "unreachable",
    sponsorSecret,
    anchorWalletFile,
    sponsorConfigured: sponsorSecret || anchorWalletFile,
    verdictProgram: process.env.NEXT_PUBLIC_VERDICT_PROGRAM_ID ?? null,
    envLengths,
    vercelEnv: process.env.VERCEL_ENV ?? null,
    envKeys: Object.keys(process.env)
      .filter((key) => /SOLANA|SPONSOR|PYTH|NEXT_PUBLIC|VERCEL_ENV/.test(key))
      .sort(),
  });
}
