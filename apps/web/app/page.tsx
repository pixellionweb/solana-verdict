"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { PmAmmClient } from "@pm-amm/sdk";
import { Modal } from "@/components/Modal";
import { useBurner } from "@/lib/burner";
import { COLLATERAL_MINT, PM_AMM_PROGRAM_ID } from "@/lib/constants";
import { computeMarketMetrics } from "@/lib/pmAmmMath";
import {
  categoryMeta,
  decodeOnchainName,
  detectMarketCategory,
  fmtDateUtc,
  shortKey,
  stateClass,
} from "@/lib/specsClient";
import { scanSpecs, STATE_LABEL, type OnchainSpec } from "@/lib/verdict";

interface Item {
  spec: OnchainSpec;
  market: any;
  specJson: any | null;
}

type FilterState = "all" | "open" | "attested" | "disputed" | "finalized";

export default function Page() {
  const { connection } = useBurner();
  const [items, setItems] = useState<Item[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<FilterState>("all");
  const [query, setQuery] = useState("");
  const [howOpen, setHowOpen] = useState(false);
  const [nowSec, setNowSec] = useState(0);

  const read = useMemo(
    () => PmAmmClient.readOnly(connection, PM_AMM_PROGRAM_ID, COLLATERAL_MINT),
    [connection]
  );

  useEffect(() => {
    setNowSec(Math.floor(Date.now() / 1000));
    const id = setInterval(() => setNowSec(Math.floor(Date.now() / 1000)), 15_000);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const onchain = await scanSpecs(connection);
        let index: Record<string, string> = {};
        try {
          const res = await fetch("/specs/index.json");
          if (res.ok) index = (await res.json()) as Record<string, string>;
        } catch {
          // no seeded registry yet
        }

        const rows: Item[] = [];
        for (const spec of onchain) {
          const market = await read.fetchMarket(spec.market).catch(() => null);
          if (!market) continue;
          let specJson: any | null = null;
          try {
            const local = localStorage.getItem(`verdict:spec:${spec.specHash}`);
            if (local) specJson = JSON.parse(local);
          } catch {
            // ignore malformed localStorage
          }
          if (!specJson && index[spec.specHash]) {
            try {
              const res = await fetch(`/specs/${index[spec.specHash]}`);
              if (res.ok) specJson = await res.json();
            } catch {
              // keep null; fall back to the on-chain name
            }
          }
          rows.push({ spec, market, specJson });
        }
        const visible = rows.filter((row) => Boolean(row.specJson));
        visible.sort(
          (a, b) =>
            (a.spec.state === 3 ? 1 : 0) - (b.spec.state === 3 ? 1 : 0) ||
            a.spec.resolveAt - b.spec.resolveAt
        );
        if (!cancelled) setItems(visible);
      } catch (err) {
        if (!cancelled) setError(err instanceof Error ? err.message : String(err));
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [connection, read]);

  const openCount = items.filter((i) => i.spec.state < 3).length;
  const resolvedCount = items.filter((i) => i.spec.state === 3).length;

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return items.filter((item) => {
      if (filter === "open" && item.spec.state !== 0) return false;
      if (filter === "attested" && item.spec.state !== 1) return false;
      if (filter === "disputed" && item.spec.state !== 2) return false;
      if (filter === "finalized" && item.spec.state !== 3) return false;
      if (!q) return true;
      const text = [
        item.specJson?.question,
        decodeOnchainName(item.market.name),
        item.specJson?.source?.url,
        item.spec.market.toBase58(),
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      return text.includes(q);
    });
  }, [items, filter, query]);

  return (
    <>
      <section className="hero-split">
        <div>
          <span className="eyebrow-pill">
            <span className="dot pulse" />
            Solana Devnet · pm-AMM + PDA Authority
          </span>
          <h1 className="hero-title">
            Markets that <span className="text-gradient">settle themselves.</span>
          </h1>
          <p className="hero-copy">
            Trade YES/NO on pm-AMM. When expiry arrives, a keeper commits raw upstream bytes,
            a SHA-256 spec hash, and a signed attestation on-chain. Only Verdict&apos;s program PDA
            can finalize — never a human key.
          </p>

          <div className="row wrap" style={{ marginTop: 24, gap: 12 }}>
            <Link className="btn btn-primary btn-lg" href="/create">
              Create a market
            </Link>
            <Link className="btn btn-outline-gradient btn-lg" href="/verify">
              Verify proofs
            </Link>
            <button
              type="button"
              className="btn btn-ghost btn-lg"
              onClick={() => setHowOpen(true)}
            >
              How it works
            </button>
          </div>

          <div className="kpi-strip">
            <div className="kpi-card">
              <img src="/images/icon-json.webp" alt="" className="kpi-icon" width={38} height={38} />
              <div>
                <div className="kpi-value">{items.length}</div>
                <div className="kpi-label">Verifiable markets</div>
              </div>
            </div>
            <div className="kpi-card">
              <img
                src="/images/icon-funding.webp"
                alt=""
                className="kpi-icon"
                width={38}
                height={38}
              />
              <div>
                <div className="kpi-value" style={{ color: "var(--accent-2)" }}>
                  {openCount}
                </div>
                <div className="kpi-label">Active / in window</div>
              </div>
            </div>
            <div className="kpi-card">
              <img
                src="/images/icon-shield.webp"
                alt=""
                className="kpi-icon"
                width={38}
                height={38}
              />
              <div>
                <div className="kpi-value" style={{ color: "var(--mint)" }}>
                  {resolvedCount}
                </div>
                <div className="kpi-label">Resolved by code</div>
              </div>
            </div>
          </div>
        </div>

        <div className="hero-visual-frame">
          <img
            src="/images/hero-oracle.jpg"
            alt="Verdict cryptographic oracle core balancing YES and NO market states"
            className="hero-visual-img"
            width={1080}
            height={720}
          />
          <div className="hero-visual-overlay" />
          <div className="hero-visual-caption">
            <div className="row" style={{ gap: 8 }}>
              <span className="dot pulse" />
              <span style={{ fontWeight: 700, color: "#fff" }}>PDA-Gated CPI</span>
            </div>
            <span className="mono muted xs">JCS RFC 8785 · Ed25519 · 5 Checks</span>
          </div>
        </div>
      </section>

      {error && (
        <div className="notice error" style={{ marginBottom: 18 }}>
          {error}
        </div>
      )}

      <section style={{ marginTop: 8 }}>
        <div className="toolbar">
          <div className="filter-tabs" role="tablist" aria-label="Filter markets by status">
            {(
              [
                ["all", `All (${items.length})`],
                ["open", "Open"],
                ["attested", "Attested"],
                ["disputed", "Disputed"],
                ["finalized", "Finalized"],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={filter === key}
                className={`filter-tab ${filter === key ? "active" : ""}`}
                onClick={() => setFilter(key)}
              >
                {label}
              </button>
            ))}
          </div>

          <input
            type="search"
            className="input"
            style={{ maxWidth: 290 }}
            placeholder="Search question, source, or address…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            aria-label="Search markets"
          />
        </div>

        <div className="grid grid-3">
          {loading &&
            Array.from({ length: 3 }).map((_, i) => (
              <div className="card market-card" key={i}>
                <div className="muted small">Scanning devnet Spec PDAs…</div>
              </div>
            ))}

          {!loading &&
            filtered.map(({ spec, market, specJson }) => {
              const cat = detectMarketCategory(specJson);
              const meta = categoryMeta(cat);
              const metrics = computeMarketMetrics(market, nowSec);
              const yesPct = Math.round(metrics.yesProb * 1000) / 10;
              const noPct = Math.round(metrics.noProb * 1000) / 10;
              const question =
                specJson?.question ??
                decodeOnchainName(market.name) ??
                `Market ${shortKey(spec.market.toBase58())}`;
              const sourceHost = (() => {
                try {
                  return specJson?.source?.url ? new URL(specJson.source.url).hostname : "oracle";
                } catch {
                  return "oracle";
                }
              })();

              return (
                <Link
                  className="card card-interactive market-card"
                  key={spec.market.toBase58()}
                  href={`/market/${spec.market.toBase58()}`}
                >
                  <div>
                    <div className="market-card-top">
                      <div className="row" style={{ gap: 10 }}>
                        <div className="market-icon-badge">
                          <img src={meta.icon} alt={meta.label} width={34} height={34} />
                        </div>
                        <div>
                          <div className="xs muted" style={{ fontWeight: 700 }}>
                            {meta.label}
                          </div>
                          <div className="xs muted mono">{sourceHost}</div>
                        </div>
                      </div>
                      <span className={`badge badge-${stateClass(spec.state)}`}>
                        {STATE_LABEL[spec.state] ?? "Open"}
                      </span>
                    </div>

                    <h3 style={{ marginTop: 14 }}>{question}</h3>
                  </div>

                  <div style={{ display: "grid", gap: 12 }}>
                    <div className="prob-wrap">
                      <div className="prob-labels">
                        <span className="prob-yes">YES {yesPct.toFixed(1)}%</span>
                        <span className="prob-no">NO {noPct.toFixed(1)}%</span>
                      </div>
                      <div className="prob-track">
                        <div className="prob-fill-yes" style={{ width: `${yesPct}%` }} />
                      </div>
                    </div>

                    <div className="between xs muted" style={{ paddingTop: 4 }}>
                      <span>
                        {spec.state === 3
                          ? `Verified ${market.winningSide === 1 ? "YES" : "NO"}`
                          : `Pool $${metrics.totalPoolUsdc.toFixed(1)} mUSDC`}
                      </span>
                      <span>{fmtDateUtc(spec.resolveAt)}</span>
                    </div>
                  </div>
                </Link>
              );
            })}
        </div>

        {!loading && filtered.length === 0 && (
          <div className="card" style={{ marginTop: 12, textAlign: "center", padding: 36 }}>
            <h3 style={{ marginTop: 0 }}>
              {items.length === 0 ? "No markets yet" : "No markets match your filter"}
            </h3>
            <p className="muted small" style={{ maxWidth: 460, margin: "8px auto 18px" }}>
              {items.length === 0
                ? "Create the first Verdict market — pick a template, set a threshold and a deadline, and the market becomes tradeable immediately."
                : "Clear your search filter or launch a brand-new verifiable prediction market."}
            </p>
            <div className="row" style={{ justifyContent: "center" }}>
              {items.length > 0 && (
                <button
                  type="button"
                  className="btn"
                  onClick={() => {
                    setFilter("all");
                    setQuery("");
                  }}
                >
                  Reset filters
                </button>
              )}
              <Link className="btn btn-primary" href="/create">
                Create a market
              </Link>
            </div>
          </div>
        )}
      </section>

      {/* High-contrast vibrant spotlight & promo band */}
      <section style={{ marginTop: 44, display: "grid", gap: 20 }}>
        <div className="contrast-band">
          <div className="between wrap" style={{ gap: 24 }}>
            <div style={{ maxWidth: 620 }}>
              <div
                className="xs"
                style={{
                  fontWeight: 800,
                  letterSpacing: "0.08em",
                  textTransform: "uppercase",
                  marginBottom: 8,
                }}
              >
                TRUSTLESS CRYPTOGRAPHIC SETTLEMENT
              </div>
              <h2
                style={{
                  margin: "0 0 8px",
                  fontSize: "clamp(24px, 3.2vw, 34px)",
                  letterSpacing: "-0.03em",
                  lineHeight: 1.12,
                }}
              >
                Verify every resolution from public bytes in one click.
              </h2>
              <p className="muted-dark" style={{ margin: 0, fontSize: 15, lineHeight: 1.55 }}>
                Recompute the canonical JCS spec hash, hash the raw API payload, re-evaluate the
                threshold rule, and validate the Ed25519 signature — in-browser or via{" "}
                <code>pnpm verify</code>.
              </p>
            </div>
            <div className="row wrap" style={{ gap: 10 }}>
              <Link
                href="/verify"
                className="btn btn-lg"
                style={{
                  background: "#05070d",
                  color: "#ffffff",
                  borderColor: "rgba(5, 7, 13, 0.4)",
                  boxShadow: "0 16px 32px -12px rgba(5, 7, 13, 0.5)",
                }}
              >
                Launch Interactive Verifier →
              </Link>
            </div>
          </div>
        </div>

        <div className="spotlight-card">
          <div className="grid grid-2" style={{ alignItems: "center", gap: 28 }}>
            <div>
              <span className="eyebrow-pill" style={{ marginBottom: 12 }}>
                Architecture · Why pm-AMM + Verdict
              </span>
              <h2 style={{ margin: "6px 0 12px", fontSize: 28, letterSpacing: "-0.025em" }}>
                Built for perps-native prediction markets.
              </h2>
              <p className="muted small" style={{ lineHeight: 1.65, marginBottom: 18 }}>
                Order books lose LPs near expiry; LMSR bleeds unboundedly; constant-product AMMs
                suffer explosive LVR at 50%. pm-AMM introduces uniform LVR with dynamic √(T−t)
                liquidity — and Verdict makes its resolution key an immutable Solana PDA.
              </p>

              <div className="grid grid-2-eq" style={{ gap: 12 }}>
                {[
                  ["01 · Create via PDA", "Market authority is Verdict's PDA, never an EOA wallet."],
                  ["02 · Trade pm-AMM", "Gaussian invariant AMM with predictable LP losses."],
                  ["03 · Attest + Dispute", "Signed evidence hash posted with 2× bond challenge window."],
                  ["04 · Finalize CPI", "PDA signs pm-AMM resolve_market after window closes."],
                ].map(([title, desc]) => (
                  <div
                    key={title}
                    style={{
                      padding: 13,
                      borderRadius: 14,
                      background: "rgba(6, 10, 20, 0.65)",
                      border: "1px solid rgba(148, 163, 184, 0.16)",
                    }}
                  >
                    <div style={{ fontWeight: 700, fontSize: 13, color: "var(--accent-2)" }}>
                      {title}
                    </div>
                    <div className="xs muted" style={{ marginTop: 4, lineHeight: 1.45 }}>
                      {desc}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div
              style={{
                borderRadius: 18,
                overflow: "hidden",
                border: "1px solid rgba(34, 211, 238, 0.32)",
                boxShadow: "0 24px 48px -18px rgba(0, 0, 0, 0.8)",
              }}
            >
              <img
                src="/images/promo-verify.jpg"
                alt="Verdict cryptographic verification shield and Solana prism"
                width={1024}
                height={576}
                style={{ width: "100%", height: "auto", display: "block" }}
              />
            </div>
          </div>
        </div>
      </section>

      <Modal
        open={howOpen}
        onClose={() => setHowOpen(false)}
        title="How Verdict Guarantees Fair Resolution"
        subtitle="Five on-chain instructions + five independent verification checks."
      >
        <div style={{ display: "grid", gap: 14 }}>
          <div className="card" style={{ padding: 15 }}>
            <div style={{ fontWeight: 700, color: "var(--mint)" }}>
              1. Immutable Authority PDA
            </div>
            <p className="small muted" style={{ margin: "6px 0 0", lineHeight: 1.55 }}>
              When a market is initialized via <code>create_market</code>, its pm-AMM{" "}
              <code>market.authority</code> is set to Verdict&apos;s program-derived address. No
              human or operator key can resolve the market manually.
            </p>
          </div>
          <div className="card" style={{ padding: 15 }}>
            <div style={{ fontWeight: 700, color: "var(--accent-2)" }}>
              2. Canonical JSON Spec + Evidence Hash
            </div>
            <p className="small muted" style={{ margin: "6px 0 0", lineHeight: 1.55 }}>
              The market spec is canonicalized with RFC 8785 (JCS) and hashed with SHA-256 on-chain.
              At expiry, the keeper posts the reading, outcome, and raw upstream API bytes hash.
            </p>
          </div>
          <div className="card" style={{ padding: 15 }}>
            <div style={{ fontWeight: 700, color: "var(--amber)" }}>
              3. Bonded Dispute Window
            </div>
            <p className="small muted" style={{ margin: "6px 0 0", lineHeight: 1.55 }}>
              Anyone can challenge an attestation inside the dispute window by posting a{" "}
              <code>2× resolver_bond</code>, freezing <code>finalize</code> immediately on-chain.
            </p>
          </div>
          <div className="between wrap" style={{ marginTop: 6 }}>
            <Link href="/verify" className="btn btn-primary" onClick={() => setHowOpen(false)}>
              Try Interactive Verifier
            </Link>
            <button type="button" className="btn btn-ghost" onClick={() => setHowOpen(false)}>
              Close
            </button>
          </div>
        </div>
      </Modal>
    </>
  );
}
