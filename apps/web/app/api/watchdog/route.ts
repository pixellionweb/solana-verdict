import { NextResponse } from "next/server";
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { resolve } from "node:path";
import {
  ComputeBudgetProgram,
  Connection,
  Keypair,
  LAMPORTS_PER_SOL,
  PublicKey,
  Transaction,
  sendAndConfirmTransaction,
} from "@solana/web3.js";
import { getAssociatedTokenAddressSync } from "@solana/spl-token";
import {
  applyRule,
  hashEvidence,
  readingFromValue,
  valueFromEvidence,
  type Spec,
} from "@verdict/core";
import { COLLATERAL_MINT, FAUCET_URL, VERDICT_PROGRAM_ID } from "@/lib/constants";
import {
  fetchAttestation,
  finalizeIx,
  postAttestationIx,
  scanSpecs,
} from "@/lib/verdict";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const RPC = process.env.SOLANA_RPC_URL ?? "https://api.devnet.solana.com";
const WALLET_PATH =
  process.env.ANCHOR_WALLET ?? resolve(homedir(), ".config/solana/id.json");
const SPECS_DIR = resolve(process.cwd(), "public/specs");

interface CheckItem {
  key: string;
  ok: boolean;
  severity: "info" | "warn" | "critical";
  message: string;
  healed?: string;
}

function loadSponsor(): Keypair | null {
  let walletJson: string | null = null;
  if (process.env.SPONSOR_SECRET) {
    walletJson = process.env.SPONSOR_SECRET.trim();
  } else if (existsSync(WALLET_PATH)) {
    walletJson = readFileSync(WALLET_PATH, "utf8");
  }
  if (!walletJson) return null;
  try {
    let parsed: unknown = JSON.parse(walletJson);
    if (typeof parsed === "string") parsed = JSON.parse(parsed);
    return Keypair.fromSecretKey(Uint8Array.from(parsed as number[]));
  } catch {
    return null;
  }
}

async function sendMailjet(subject: string, html: string, text: string): Promise<boolean> {
  const apiKey = process.env.MAILJET_API_KEY;
  const secretKey = process.env.MAILJET_SECRET_KEY;
  const to = process.env.ALERT_EMAIL_TO;
  const fromEmail = process.env.ALERT_EMAIL_FROM ?? to;
  if (!apiKey || !secretKey || !to || !fromEmail) return false;

  const auth = Buffer.from(`${apiKey}:${secretKey}`).toString("base64");
  const res = await fetch("https://api.mailjet.com/v3.1/send", {
    method: "POST",
    headers: {
      Authorization: `Basic ${auth}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      Messages: [
        {
          From: { Email: fromEmail, Name: "Verdict Cloud Watchdog" },
          To: [{ Email: to }],
          Subject: subject,
          TextPart: text,
          HTMLPart: html,
        },
      ],
    }),
  });
  return res.ok;
}

export async function GET(req: Request) {
  const cronSecret = process.env.CRON_SECRET;
  if (cronSecret) {
    const auth = req.headers.get("authorization");
    if (auth !== `Bearer ${cronSecret}`) {
      return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
    }
  }

  const url = new URL(req.url);
  if (url.searchParams.get("testEmail") === "1") {
    const sent = await sendMailjet(
      "[Verdict Watchdog] Cloud Test Alert",
      "<h2>Verdict Cloud Watchdog</h2><p>Mailjet alerting from Vercel is active.</p>",
      "Verdict Cloud Watchdog: Mailjet alerting from Vercel is active."
    );
    return NextResponse.json({ ok: sent, emailSent: sent }, { status: sent ? 200 : 500 });
  }

  const checks: CheckItem[] = [];
  const now = Math.floor(Date.now() / 1000);
  const connection = new Connection(RPC, "confirmed");
  const sponsor = loadSponsor();

  if (!sponsor) {
    checks.push({
      key: "sponsor_config",
      ok: false,
      severity: "critical",
      message: "SPONSOR_SECRET is not configured on this deployment",
    });
  } else {
    checks.push({
      key: "sponsor_config",
      ok: true,
      severity: "info",
      message: `Sponsor loaded (${sponsor.publicKey.toBase58().slice(0, 6)}…)`,
    });
  }

  // 1. Verdict program & Spec scan
  let specs: Awaited<ReturnType<typeof scanSpecs>> = [];
  try {
    const prog = await connection.getAccountInfo(VERDICT_PROGRAM_ID);
    const progOk = Boolean(prog?.executable);
    checks.push({
      key: "verdict_program",
      ok: progOk,
      severity: "critical",
      message: progOk ? "Verdict program executable on devnet" : "Verdict program missing",
    });
    specs = await scanSpecs(connection);
  } catch (err) {
    checks.push({
      key: "verdict_program",
      ok: false,
      severity: "critical",
      message: `RPC error: ${err instanceof Error ? err.message : String(err)}`,
    });
  }

  // 2. Sponsor SOL & mUSDC balances + self-heal
  if (sponsor) {
    try {
      let sol = (await connection.getBalance(sponsor.publicKey)) / LAMPORTS_PER_SOL;
      let healedSol: string | undefined;
      if (sol < 0.6) {
        try {
          const sig = await connection.requestAirdrop(sponsor.publicKey, 1 * LAMPORTS_PER_SOL);
          await connection.confirmTransaction(sig, "confirmed");
          sol = (await connection.getBalance(sponsor.publicKey)) / LAMPORTS_PER_SOL;
          healedSol = `Auto-airdropped 1 SOL (now ${sol.toFixed(2)} SOL)`;
        } catch {
          // devnet rate limit
        }
      }
      checks.push({
        key: "sponsor_sol",
        ok: sol >= 0.25,
        severity: sol < 0.25 ? "critical" : "warn",
        message: `Sponsor SOL: ${sol.toFixed(3)} SOL`,
        healed: healedSol,
      });

      const ata = getAssociatedTokenAddressSync(COLLATERAL_MINT, sponsor.publicKey);
      let usdc = await connection
        .getTokenAccountBalance(ata)
        .then((b) => b.value.uiAmount ?? 0)
        .catch(() => 0);
      let healedUsdc: string | undefined;
      if (usdc < 500) {
        try {
          const fRes = await fetch(FAUCET_URL, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ wallet: sponsor.publicKey.toBase58() }),
            signal: AbortSignal.timeout(12_000),
          });
          if (fRes.ok) {
            usdc = await connection
              .getTokenAccountBalance(ata)
              .then((b) => b.value.uiAmount ?? 0)
              .catch(() => usdc);
            healedUsdc = `Auto-topped up sponsor mUSDC (now ${usdc})`;
          }
        } catch {
          // external faucet daily cap
        }
      }
      checks.push({
        key: "sponsor_usdc",
        ok: usdc >= 100,
        severity: "warn",
        message: `Sponsor mUSDC: ${usdc}`,
        healed: healedUsdc,
      });
    } catch (err) {
      checks.push({
        key: "sponsor_balances",
        ok: false,
        severity: "warn",
        message: `Balance check failed: ${err instanceof Error ? err.message : String(err)}`,
      });
    }
  }

  // 3. Open market coverage & serverless backup settlement for stuck seeded markets
  try {
    const index = JSON.parse(readFileSync(resolve(SPECS_DIR, "index.json"), "utf8")) as Record<
      string,
      string
    >;
    const openFuture = specs.filter(
      (s) => index[s.specHash] && s.state === 0 && s.resolveAt > now + 3600
    );
    checks.push({
      key: "open_markets",
      ok: openFuture.length >= 1,
      severity: "warn",
      message: `${openFuture.length} tradeable Open market(s) active`,
    });

    const stuck: string[] = [];
    const healedMarkets: string[] = [];
    for (const s of specs) {
      const file = index[s.specHash];
      if (!file) continue;

      if (s.state === 0 && now > s.resolveAt + 180) {
        if (sponsor && s.resolver.equals(sponsor.publicKey)) {
          try {
            const specJson = JSON.parse(readFileSync(resolve(SPECS_DIR, file), "utf8")) as Spec;
            const pyth = specJson.source.url.includes("pyth");
            const headers =
              pyth && process.env.PYTH_API_KEY
                ? { authorization: `Bearer ${process.env.PYTH_API_KEY}` }
                : undefined;
            const mRes = await fetch(specJson.source.url, { cache: "no-store", headers });
            if (mRes.ok) {
              const raw = new Uint8Array(await mRes.arrayBuffer());
              const value = valueFromEvidence(specJson, raw);
              const reading = readingFromValue(value);
              const outcome = applyRule(reading, specJson.rule);
              const evidenceHash = hashEvidence(raw);
              const ix = postAttestationIx({
                market: s.market,
                spec: s.address,
                resolver: sponsor.publicKey,
                reading: BigInt(reading),
                outcome,
                evidenceHash: Buffer.from(evidenceHash, "hex"),
              });
              const tx = new Transaction().add(
                ComputeBudgetProgram.setComputeUnitLimit({ units: 400_000 }),
                ix
              );
              const sig = await sendAndConfirmTransaction(connection, tx, [sponsor], {
                commitment: "confirmed",
              });
              healedMarkets.push(`attested ${s.market.toBase58().slice(0, 6)} (${sig.slice(0, 8)})`);
              continue;
            }
          } catch {
            // fall through to stuck list
          }
        }
        stuck.push(`${s.market.toBase58().slice(0, 6)} (Open past resolveAt)`);
      } else if (s.state === 1) {
        const att = await fetchAttestation(connection, s.market).catch(() => null);
        if (att && now >= att.postedAt + s.disputeSecs + 60) {
          if (sponsor) {
            try {
              const ix = finalizeIx({
                market: s.market,
                spec: s.address,
                resolver: s.resolver,
              });
              const tx = new Transaction().add(
                ComputeBudgetProgram.setComputeUnitLimit({ units: 400_000 }),
                ix
              );
              const sig = await sendAndConfirmTransaction(connection, tx, [sponsor], {
                commitment: "confirmed",
              });
              healedMarkets.push(`finalized ${s.market.toBase58().slice(0, 6)} (${sig.slice(0, 8)})`);
              continue;
            } catch {
              // fall through
            }
          }
          stuck.push(`${s.market.toBase58().slice(0, 6)} (Attested past dispute window)`);
        }
      }
    }

    checks.push({
      key: "market_settlement",
      ok: stuck.length === 0,
      severity: "warn",
      message:
        stuck.length === 0
          ? "All due markets settled cleanly"
          : `Stuck markets: ${stuck.join(", ")}`,
      healed: healedMarkets.length > 0 ? healedMarkets.join("; ") : undefined,
    });
  } catch (err) {
    checks.push({
      key: "market_settlement",
      ok: false,
      severity: "warn",
      message: `Market scan error: ${err instanceof Error ? err.message : String(err)}`,
    });
  }

  // 4. Upstream data feeds
  for (const [key, feedUrl] of [
    ["binance_api", "https://fapi.binance.com/fapi/v1/premiumIndex?symbol=SOLUSDT"],
    ["coingecko_api", "https://api.coingecko.com/api/v3/simple/price?ids=solana&vs_currencies=usd"],
  ] as const) {
    try {
      const r = await fetch(feedUrl, { signal: AbortSignal.timeout(10_000) });
      const geoBlockedUs = key === "binance_api" && r.status === 451;
      checks.push({
        key,
        ok: r.ok || geoBlockedUs,
        severity: geoBlockedUs ? "info" : "warn",
        message: geoBlockedUs
          ? `${key} -> 451 (expected US region geo-block on Vercel iad1)`
          : r.ok
            ? `${key} -> ${r.status}`
            : `${key} returned ${r.status}`,
      });
    } catch (err) {
      checks.push({
        key,
        ok: false,
        severity: "warn",
        message: `${key} unreachable: ${err instanceof Error ? err.message : String(err)}`,
      });
    }
  }

  const failures = checks.filter((c) => !c.ok);
  let emailSent = false;
  if (failures.length > 0) {
    const htmlList = failures
      .map((f) => `<li><b>[${f.severity.toUpperCase()}] ${f.key}</b>: ${f.message}</li>`)
      .join("");
    const textList = failures
      .map((f) => `- [${f.severity.toUpperCase()}] ${f.key}: ${f.message}`)
      .join("\n");
    emailSent = await sendMailjet(
      `[Verdict ALERT] ${failures.length} issue(s) detected on production`,
      `<h2>Verdict Cloud Watchdog Alert</h2><ul>${htmlList}</ul>`,
      `Verdict Cloud Watchdog Alert:\n${textList}`
    );
  }

  return NextResponse.json(
    {
      ok: failures.length === 0,
      timestamp: new Date().toISOString(),
      checks,
      failures: failures.length,
      emailSent,
    },
    { status: failures.length === 0 ? 200 : 500 }
  );
}
