/**
 * Verdict 15-minute Watchdog & Self-Healer.
 *
 * Checks production Vercel routes/health, devnet RPC & program, sponsor SOL/mUSDC
 * balances, live Open markets, keeper liveness, and upstream oracle endpoints.
 * Attempts safe self-healing (devnet SOL airdrop, pm-AMM mUSDC faucet top-up,
 * restarting local keeper) and sends an email via Mailjet if an issue cannot be
 * resolved automatically.
 *
 * Usage:
 *   pnpm watchdog                 # run one full check + self-heal cycle
 *   pnpm watchdog -- --test-email # send a test email via Mailjet
 */
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, openSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { Connection, Keypair, LAMPORTS_PER_SOL, PublicKey } from "@solana/web3.js";
import { getAssociatedTokenAddressSync } from "@solana/spl-token";
import { COLLATERAL_MINT, VERDICT_PROGRAM_ID } from "../apps/web/lib/constants.js";
import { fetchAttestation, scanSpecs } from "../apps/web/lib/verdict.js";

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");

function loadDotEnvFile(filePath: string) {
  if (!existsSync(filePath)) return;
  const lines = readFileSync(filePath, "utf8").split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq <= 0) continue;
    const key = trimmed.slice(0, eq).trim();
    let val = trimmed.slice(eq + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    if (!(key in process.env)) {
      process.env[key] = val;
    }
  }
}

loadDotEnvFile(join(REPO_ROOT, ".env.local"));
loadDotEnvFile(join(REPO_ROOT, "apps/web/.env.local"));

const WEB_URL = (process.env.VERDICT_WEB_URL ?? "https://solana-verdict.vercel.app").replace(/\/$/, "");
const RPC_URL = process.env.SOLANA_RPC_URL ?? "https://api.devnet.solana.com";
const FAUCET_URL = "https://pm-amm-devnet.vercel.app/api/faucet";
const STATE_FILE = join(REPO_ROOT, ".toolchain/watchdog-state.json");
const KEEPER_LOG = join(REPO_ROOT, ".toolchain/keeper.log");
const ALERT_COOLDOWN_MS = 6 * 60 * 60 * 1000; // 6 hours per ongoing incident

interface CheckResult {
  key: string;
  ok: boolean;
  severity: "info" | "warn" | "critical";
  message: string;
  healed?: string;
}

interface WatchdogState {
  activeFailures: string[];
  lastAlertAt: number;
}

function loadState(): WatchdogState {
  try {
    if (existsSync(STATE_FILE)) {
      return JSON.parse(readFileSync(STATE_FILE, "utf8")) as WatchdogState;
    }
  } catch {
    // ignore
  }
  return { activeFailures: [], lastAlertAt: 0 };
}

function saveState(state: WatchdogState) {
  mkdirSync(dirname(STATE_FILE), { recursive: true });
  writeFileSync(STATE_FILE, JSON.stringify(state, null, 2) + "\n");
}

function resolveSponsorPubkey(): PublicKey {
  const walletPath =
    process.env.ANCHOR_WALLET ?? resolve(homedir(), ".config/solana/id.json");
  if (existsSync(walletPath)) {
    const kp = Keypair.fromSecretKey(Uint8Array.from(JSON.parse(readFileSync(walletPath, "utf8"))));
    return kp.publicKey;
  }
  return new PublicKey("9C9C1EFKuqJMmM4dZ7EJTW4mvZD65g4p2HK95ayo3nfS");
}

async function isKeeperRunning(): Promise<boolean> {
  const { execSync } = await import("node:child_process");
  try {
    const out = execSync('pgrep -f "keeper/src/index"', { encoding: "utf8" }).trim();
    return out.length > 0;
  } catch {
    return false;
  }
}

function startKeeperDetached(): boolean {
  try {
    mkdirSync(dirname(KEEPER_LOG), { recursive: true });
    const out = openSync(KEEPER_LOG, "a");
    const child = spawn("pnpm", ["keeper"], {
      cwd: REPO_ROOT,
      detached: true,
      stdio: ["ignore", out, out],
      env: process.env,
    });
    child.unref();
    return true;
  } catch {
    return false;
  }
}

async function sendMailjetEmail(subject: string, html: string, text: string): Promise<boolean> {
  const apiKey = process.env.MAILJET_API_KEY;
  const secretKey = process.env.MAILJET_SECRET_KEY;
  const to = process.env.ALERT_EMAIL_TO;
  const fromEmail = process.env.ALERT_EMAIL_FROM ?? to;

  if (!apiKey || !secretKey || !to || !fromEmail) {
    console.warn(
      "[watchdog] MAILJET_API_KEY, MAILJET_SECRET_KEY, or ALERT_EMAIL_TO not set — skipping email send."
    );
    return false;
  }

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
          From: { Email: fromEmail, Name: "Verdict Watchdog" },
          To: [{ Email: to }],
          Subject: subject,
          TextPart: text,
          HTMLPart: html,
        },
      ],
    }),
  });

  if (!res.ok) {
    const body = await res.text().catch(() => "");
    console.error(`[watchdog] Mailjet API error (${res.status}): ${body}`);
    return false;
  }
  console.log(`[watchdog] Email sent via Mailjet to ${to}: ${subject}`);
  return true;
}

async function runChecks(): Promise<CheckResult[]> {
  const results: CheckResult[] = [];
  const now = Math.floor(Date.now() / 1000);

  // 1. Production /api/health
  try {
    const res = await fetch(`${WEB_URL}/api/health`, { signal: AbortSignal.timeout(15_000) });
    const json = (await res.json()) as {
      ok?: boolean;
      cluster?: string;
      sponsorConfigured?: boolean;
      rpcHost?: string;
    };
    const ok = res.ok && Boolean(json.ok) && json.cluster === "devnet" && Boolean(json.sponsorConfigured);
    results.push({
      key: "prod_health",
      ok,
      severity: "critical",
      message: ok
        ? `Prod /api/health OK (${json.rpcHost}, cluster=${json.cluster})`
        : `Prod /api/health unhealthy: ${JSON.stringify(json)}`,
    });
  } catch (err) {
    results.push({
      key: "prod_health",
      ok: false,
      severity: "critical",
      message: `Prod /api/health unreachable: ${err instanceof Error ? err.message : String(err)}`,
    });
  }

  // 2. Production pages & evidence API
  const routes = [
    "/",
    "/create",
    "/verify",
    "/how-it-works",
    "/api/evidence?hash=1b01ad3f3c1ef9697397b2e0503caed99fcec1d45dbf0a82dd64de796e32bcf7&kind=attestation",
  ];
  for (const r of routes) {
    try {
      const resp = await fetch(`${WEB_URL}${r}`, { signal: AbortSignal.timeout(15_000) });
      results.push({
        key: `route_${r.split("?")[0]}`,
        ok: resp.ok,
        severity: "critical",
        message: resp.ok ? `Route ${r.split("?")[0]} -> ${resp.status}` : `Route ${r} returned ${resp.status}`,
      });
    } catch (err) {
      results.push({
        key: `route_${r.split("?")[0]}`,
        ok: false,
        severity: "critical",
        message: `Route ${r} failed: ${err instanceof Error ? err.message : String(err)}`,
      });
    }
  }

  // 3. Solana Devnet RPC, Program & Markets
  const connection = new Connection(RPC_URL, "confirmed");
  const sponsorPubkey = resolveSponsorPubkey();
  let specs: Awaited<ReturnType<typeof scanSpecs>> = [];

  try {
    const progInfo = await connection.getAccountInfo(VERDICT_PROGRAM_ID);
    const progOk = Boolean(progInfo?.executable);
    results.push({
      key: "verdict_program",
      ok: progOk,
      severity: "critical",
      message: progOk
        ? `Verdict program ${VERDICT_PROGRAM_ID.toBase58().slice(0, 8)}… executable on devnet`
        : "Verdict program account missing or not executable",
    });
    specs = await scanSpecs(connection);
  } catch (err) {
    results.push({
      key: "verdict_program",
      ok: false,
      severity: "critical",
      message: `Solana RPC error: ${err instanceof Error ? err.message : String(err)}`,
    });
  }

  // 4. Sponsor Wallet SOL & mUSDC balances (+ self-heal)
  try {
    let sol = (await connection.getBalance(sponsorPubkey)) / LAMPORTS_PER_SOL;
    let healedSol: string | undefined;
    if (sol < 0.6) {
      try {
        const sig = await connection.requestAirdrop(sponsorPubkey, 1 * LAMPORTS_PER_SOL);
        await connection.confirmTransaction(sig, "confirmed");
        sol = (await connection.getBalance(sponsorPubkey)) / LAMPORTS_PER_SOL;
        healedSol = `Auto-airdropped 1 SOL to sponsor (now ${sol.toFixed(2)} SOL)`;
      } catch {
        // devnet airdrop rate-limited
      }
    }
    results.push({
      key: "sponsor_sol",
      ok: sol >= 0.25,
      severity: sol < 0.25 ? "critical" : "warn",
      message: `Sponsor SOL balance: ${sol.toFixed(3)} SOL`,
      healed: healedSol,
    });

    const ata = getAssociatedTokenAddressSync(COLLATERAL_MINT, sponsorPubkey);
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
          body: JSON.stringify({ wallet: sponsorPubkey.toBase58() }),
          signal: AbortSignal.timeout(15_000),
        });
        if (fRes.ok) {
          await new Promise((r) => setTimeout(r, 2000));
          usdc = await connection
            .getTokenAccountBalance(ata)
            .then((b) => b.value.uiAmount ?? 0)
            .catch(() => usdc);
          healedUsdc = `Auto-topped up sponsor mUSDC via pm-AMM faucet (now ${usdc} mUSDC)`;
        }
      } catch {
        // external faucet cap
      }
    }
    results.push({
      key: "sponsor_usdc",
      ok: usdc >= 100,
      severity: "warn",
      message: `Sponsor mUSDC balance: ${usdc} mUSDC`,
      healed: healedUsdc,
    });
  } catch (err) {
    results.push({
      key: "sponsor_balances",
      ok: false,
      severity: "warn",
      message: `Failed checking sponsor balances: ${err instanceof Error ? err.message : String(err)}`,
    });
  }

  // 5. Active Open Markets Check
  try {
    const index = JSON.parse(
      readFileSync(join(REPO_ROOT, "apps/web/public/specs/index.json"), "utf8")
    ) as Record<string, string>;
    const openFuture = specs.filter(
      (s) => index[s.specHash] && s.state === 0 && s.resolveAt > now + 3600
    );
    results.push({
      key: "open_markets",
      ok: openFuture.length >= 1,
      severity: "warn",
      message:
        openFuture.length >= 1
          ? `${openFuture.length} tradeable Open market(s) active`
          : "0 Open markets available for judges to trade on homepage",
    });

    // 6. Keeper & Stuck Market Self-Healing
    const stuckSpecs: string[] = [];
    for (const s of specs) {
      if (!index[s.specHash]) continue;
      if (s.state === 0 && now > s.resolveAt + 300) {
        stuckSpecs.push(`${s.market.toBase58().slice(0, 6)} (Open past resolveAt)`);
      } else if (s.state === 1) {
        const att = await fetchAttestation(connection, s.market).catch(() => null);
        if (att && now > att.postedAt + s.disputeSecs + 300) {
          stuckSpecs.push(`${s.market.toBase58().slice(0, 6)} (Attested past dispute window)`);
        }
      }
    }

    const keeperUp = await isKeeperRunning();
    let healedKeeper: string | undefined;
    if (!keeperUp && process.env.AUTO_RESTART_KEEPER !== "0") {
      if (startKeeperDetached()) {
        healedKeeper = "Keeper was stopped — restarted detached (`pnpm keeper`)";
      }
    }

    results.push({
      key: "keeper_liveness",
      ok: stuckSpecs.length === 0,
      severity: "warn",
      message:
        stuckSpecs.length === 0
          ? `No stuck markets (keeper running=${keeperUp || Boolean(healedKeeper)})`
          : `Stuck markets detected: ${stuckSpecs.join(", ")}`,
      healed: healedKeeper,
    });
  } catch (err) {
    results.push({
      key: "market_scan",
      ok: false,
      severity: "warn",
      message: `Market scan failed: ${err instanceof Error ? err.message : String(err)}`,
    });
  }

  // 7. Upstream Data Oracles
  for (const [name, url] of [
    ["binance_api", "https://fapi.binance.com/fapi/v1/premiumIndex?symbol=SOLUSDT"],
    ["coingecko_api", "https://api.coingecko.com/api/v3/simple/price?ids=solana&vs_currencies=usd"],
  ] as const) {
    try {
      const r = await fetch(url, { signal: AbortSignal.timeout(10_000) });
      results.push({
        key: name,
        ok: r.ok,
        severity: "warn",
        message: r.ok ? `${name} -> ${r.status}` : `${name} returned ${r.status}`,
      });
    } catch (err) {
      results.push({
        key: name,
        ok: false,
        severity: "warn",
        message: `${name} unreachable: ${err instanceof Error ? err.message : String(err)}`,
      });
    }
  }

  return results;
}

async function main() {
  if (process.argv.includes("--test-email")) {
    const sent = await sendMailjetEmail(
      "[Verdict Watchdog] Test Alert — Monitoring Active",
      `<h2>Verdict Watchdog Test</h2><p>Mailjet alerting is configured and working for <strong>${WEB_URL}</strong>.</p>`,
      `Verdict Watchdog Test: Mailjet alerting is configured and working for ${WEB_URL}.`
    );
    process.exit(sent ? 0 : 1);
  }

  const ts = new Date().toISOString();
  console.log(`\n[watchdog] ${ts} — checking ${WEB_URL}`);
  const results = await runChecks();

  for (const r of results) {
    const icon = r.ok ? "PASS" : "FAIL";
    console.log(`  [${icon}] ${r.key}: ${r.message}${r.healed ? ` | HEALED: ${r.healed}` : ""}`);
  }

  const failures = results.filter((r) => !r.ok);
  const state = loadState();
  const failureKeys = failures.map((f) => f.key).sort();

  if (failures.length > 0) {
    const hasNew = failureKeys.some((k) => !state.activeFailures.includes(k));
    const cooldownElapsed = Date.now() - state.lastAlertAt > ALERT_COOLDOWN_MS;
    if (hasNew || cooldownElapsed) {
      const rowsHtml = failures
        .map(
          (f) =>
            `<li><strong>[${f.severity.toUpperCase()}] ${f.key}</strong>: ${f.message}${f.healed ? ` (Self-heal attempted: ${f.healed})` : ""}</li>`
        )
        .join("");
      const textBody = failures
        .map((f) => `- [${f.severity.toUpperCase()}] ${f.key}: ${f.message}`)
        .join("\n");
      await sendMailjetEmail(
        `[Verdict ALERT] ${failures.length} issue(s) detected on ${WEB_URL}`,
        `<h2>Verdict Watchdog Incident Report</h2><p>Timestamp: ${ts}</p><ul>${rowsHtml}</ul><p>All passing checks: ${results.length - failures.length}/${results.length}.</p>`,
        `Verdict Watchdog Incident (${ts}):\n${textBody}`
      );
      state.lastAlertAt = Date.now();
    }
    state.activeFailures = failureKeys;
    saveState(state);
    process.exitCode = 1;
    return;
  }

  if (state.activeFailures.length > 0) {
    await sendMailjetEmail(
      `[Verdict RESOLVED] All ${results.length} checks healthy`,
      `<h2>Verdict Watchdog Recovered</h2><p>All ${results.length} checks passed at ${ts} for <a href="${WEB_URL}">${WEB_URL}</a>.</p>`,
      `Verdict Watchdog Recovered: All ${results.length} checks passed at ${ts}.`
    );
  }
  state.activeFailures = [];
  saveState(state);
}

main().catch((err) => {
  console.error("[watchdog] fatal:", err);
  process.exit(1);
});
