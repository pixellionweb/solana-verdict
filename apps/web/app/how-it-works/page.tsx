import Link from "next/link";

const STEPS = [
  {
    num: "01",
    title: "Lock the Rule in a Solana PDA",
    icon: "/images/icon-step-lock.webp",
    accent: "var(--accent-bright)",
    summary:
      "When a market is created, its pm-AMM authority is permanently set to Verdict's Program Derived Address (PDA) — not a person's wallet.",
    detail:
      "The exact question, API source, JSON path, and threshold rule are canonicalized with RFC 8785 (JCS) and stored on-chain as a SHA-256 spec hash.",
  },
  {
    num: "02",
    title: "Trade YES / NO with Uniform LVR",
    icon: "/images/icon-funding.webp",
    accent: "var(--accent-2)",
    summary:
      "Traders buy YES or NO shares immediately on pm-AMM, a Gaussian-invariant AMM built specifically for markets with a deadline.",
    detail:
      "Dynamic √(T−t) liquidity withdrawal keeps LP losses predictable instead of bleeding out near expiry.",
  },
  {
    num: "03",
    title: "Keeper Attests & Opens Challenge Window",
    icon: "/images/icon-step-keeper.webp",
    accent: "var(--amber)",
    summary:
      "At expiry, the keeper fetches the upstream API, hashes the exact raw response bytes, signs the reading, and posts the attestation on-chain.",
    detail:
      "A bonded dispute window opens immediately. Anyone can challenge a bad reading by posting a 2× bond — freezing settlement on-chain.",
  },
  {
    num: "04",
    title: "Code Finalizes & Winners Redeem 1:1",
    icon: "/images/icon-step-payout.webp",
    accent: "var(--mint)",
    summary:
      "Once the dispute window closes unchallenged, anyone can trigger finalize. Verdict's PDA signs pm-AMM resolve_market via CPI.",
    detail:
      "Winning shares redeem 1:1 for mUSDC from the vault, and the resolver reclaims their SOL bond.",
  },
];

const AMM_COMPARISON = [
  {
    venue: "Order Book",
    problem: "Market makers vanish near expiry; thin two-sided liquidity on 50/50 events.",
    resolution: "Operator-controlled",
    highlight: false,
  },
  {
    venue: "LMSR",
    problem: "Liquidity providers are guaranteed to lose their entire deposit at expiry.",
    resolution: "Centralized oracle",
    highlight: false,
  },
  {
    venue: "Constant-Product (xy=k)",
    problem: "Loss-versus-rebalancing (LVR) explodes near 50% and near expiry.",
    resolution: "Multisig / manual",
    highlight: false,
  },
  {
    venue: "pm-AMM + Verdict",
    problem: "Uniform LVR with dynamic √(T−t) liquidity — predictable LP economics.",
    resolution: "Immutable PDA + 5 Checks",
    highlight: true,
  },
];

const FIVE_CHECKS = [
  {
    n: "1",
    name: "specHash",
    desc: "Recomputes sha256(JCS(spec)) and matches it against the on-chain Spec PDA.",
  },
  {
    n: "2",
    name: "evidenceHash",
    desc: "Hashes the raw upstream API bytes and verifies it matches the committed hash.",
  },
  {
    n: "3",
    name: "reading",
    desc: "Re-extracts the JSON dot path and scale factor from the raw bytes into micro-units.",
  },
  {
    n: "4",
    name: "outcome",
    desc: "Re-evaluates the threshold rule (≥, ≤, =) against the recomputed reading.",
  },
  {
    n: "5",
    name: "signature",
    desc: "Validates the Ed25519 resolver signature over the canonical attestation payload.",
  },
];

export default function HowItWorksPage() {
  return (
    <div style={{ paddingTop: 28 }}>
      <Link href="/" className="small muted">
        ← All Markets
      </Link>

      {/* Split Hero */}
      <section className="hero-split" style={{ paddingTop: 24 }}>
        <div>
          <span className="eyebrow-pill">
            <span className="dot pulse" />
            About Verdict · Protocol Explainer
          </span>
          <h1 className="hero-title">
            Code replaces the <span className="text-gradient">resolution key.</span>
          </h1>
          <p className="hero-copy">
            Today, whoever holds a prediction market&apos;s resolution key decides who gets paid.
            Verdict replaces that human key with a Solana program PDA that can only settle a market
            after a public spec, raw API evidence, and a bonded dispute window all agree.
          </p>

          <div className="row wrap" style={{ marginTop: 24, gap: 12 }}>
            <Link href="/create" className="btn btn-primary btn-lg">
              Create a market
            </Link>
            <Link href="/verify" className="btn btn-outline-gradient btn-lg">
              Launch Verifier
            </Link>
            <Link href="/" className="btn btn-ghost btn-lg">
              Browse markets
            </Link>
          </div>
        </div>

        <div className="hero-visual-frame">
          <img
            src="/images/about-pda-hero.jpg"
            alt="Verdict cryptographic PDA vault replacing a human resolution key"
            className="hero-visual-img"
            width={1080}
            height={720}
          />
          <div className="hero-visual-overlay" />
          <div className="hero-visual-caption">
            <div className="row" style={{ gap: 8 }}>
              <span className="dot pulse" />
              <span style={{ fontWeight: 700, color: "#fff" }}>Program-Derived Authority</span>
            </div>
            <span className="mono muted xs">9c8w…zszJ → CPI → pm-AMM</span>
          </div>
        </div>
      </section>

      {/* Before vs After Comparison */}
      <section style={{ marginTop: 18 }}>
        <div className="grid grid-2-eq" style={{ gap: 18 }}>
          <div
            className="card"
            style={{
              borderColor: "rgba(244, 63, 94, 0.3)",
              background:
                "linear-gradient(180deg, rgba(35, 16, 28, 0.72) 0%, rgba(13, 16, 28, 0.9) 100%)",
            }}
          >
            <span className="badge badge-disputed" style={{ marginBottom: 12 }}>
              Legacy Prediction Markets
            </span>
            <h3 style={{ margin: "0 0 10px", fontSize: 20 }}>Trust an Operator Key</h3>
            <ul
              className="small muted"
              style={{ margin: 0, paddingLeft: 18, lineHeight: 1.75 }}
            >
              <li>One admin wallet or opaque multisig decides the final outcome.</li>
              <li>No cryptographic proof showing which exact API response was used.</li>
              <li>No on-chain dispute window or financial bond to penalize bad calls.</li>
              <li>Traders must trust the operator not to censor, delay, or rug payouts.</li>
            </ul>
          </div>

          <div
            className="card"
            style={{
              borderColor: "rgba(20, 241, 149, 0.38)",
              background:
                "linear-gradient(180deg, rgba(12, 32, 34, 0.75) 0%, rgba(11, 16, 28, 0.92) 100%)",
            }}
          >
            <span className="badge badge-finalized" style={{ marginBottom: 12 }}>
              With Verdict on Solana
            </span>
            <h3 style={{ margin: "0 0 10px", fontSize: 20 }}>Trust Recomputable Code</h3>
            <ul
              className="small"
              style={{ margin: 0, paddingLeft: 18, lineHeight: 1.75, color: "#d1fae5" }}
            >
              <li>
                <code>market.authority</code> is an immutable Solana PDA — humans cannot sign it.
              </li>
              <li>Deterministic JSON spec hash is locked on-chain from minute zero.</li>
              <li>Raw upstream API bytes &amp; Ed25519 signature are published for all to check.</li>
              <li>Anyone can challenge inside the dispute window with a 2× bond.</li>
            </ul>
          </div>
        </div>
      </section>

      {/* 4-Step Lifecycle */}
      <section style={{ marginTop: 48 }}>
        <div className="between wrap" style={{ marginBottom: 20 }}>
          <div>
            <span className="eyebrow-pill" style={{ marginBottom: 10 }}>
              End-to-End Lifecycle
            </span>
            <h2 style={{ margin: "4px 0 0", fontSize: "clamp(24px, 3vw, 34px)" }}>
              Four deterministic steps from creation to payout
            </h2>
          </div>
        </div>

        <div className="grid grid-2-eq" style={{ gap: 18 }}>
          {STEPS.map((step) => (
            <div className="card card-interactive" key={step.num}>
              <div className="row" style={{ alignItems: "flex-start", gap: 16 }}>
                <div
                  className="market-icon-badge"
                  style={{ width: 60, height: 60, borderRadius: 16 }}
                >
                  <img src={step.icon} alt={step.title} width={46} height={46} />
                </div>
                <div style={{ flex: 1 }}>
                  <div
                    className="xs mono"
                    style={{ fontWeight: 800, color: step.accent, letterSpacing: "0.06em" }}
                  >
                    STEP {step.num}
                  </div>
                  <h3 style={{ margin: "4px 0 8px", fontSize: 18 }}>{step.title}</h3>
                  <p className="small" style={{ margin: "0 0 8px", lineHeight: 1.55 }}>
                    {step.summary}
                  </p>
                  <p className="xs muted" style={{ margin: 0, lineHeight: 1.55 }}>
                    {step.detail}
                  </p>
                </div>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Vibrant Contrast Banner: Perps-Native & Pipeline Visual */}
      <section style={{ marginTop: 44, display: "grid", gap: 22 }}>
        <div className="contrast-band">
          <div className="between wrap" style={{ gap: 24 }}>
            <div style={{ maxWidth: 640 }}>
              <div
                className="xs"
                style={{
                  fontWeight: 800,
                  letterSpacing: "0.08em",
                  textTransform: "uppercase",
                  marginBottom: 8,
                }}
              >
                FLAGSHIP USE CASES · PERPS-NATIVE MARKETS
              </div>
              <h2
                style={{
                  margin: "0 0 8px",
                  fontSize: "clamp(22px, 3vw, 32px)",
                  letterSpacing: "-0.025em",
                }}
              >
                Hedge risks a perpetual swap cannot cover.
              </h2>
              <p className="muted-dark" style={{ margin: 0, fontSize: 15, lineHeight: 1.55 }}>
                Funding-rate spikes, open-interest drops, liquidation cascades, and spot price
                strikes — trade binary outcomes with predictable LP math and verifiable API proofs.
              </p>
            </div>
            <Link
              href="/create"
              className="btn btn-lg"
              style={{
                background: "#05070d",
                color: "#ffffff",
                borderColor: "rgba(5, 7, 13, 0.4)",
              }}
            >
              Launch a Market →
            </Link>
          </div>
        </div>

        {/* Why pm-AMM + Pipeline visual */}
        <div className="spotlight-card">
          <div className="grid grid-2" style={{ alignItems: "center", gap: 28 }}>
            <div>
              <span className="eyebrow-pill" style={{ marginBottom: 12 }}>
                AMM Economics · Why pm-AMM
              </span>
              <h2 style={{ margin: "6px 0 12px", fontSize: 28 }}>
                Why Verdict builds on pm-AMM
              </h2>
              <p className="muted small" style={{ lineHeight: 1.6, marginBottom: 18 }}>
                Unlike order-book venues where resolution is tied to an operator account, pm-AMM
                lets any market assign an arbitrary account — including a program PDA — as its{" "}
                <code>market.authority</code>.
              </p>

              <div style={{ display: "grid", gap: 10 }}>
                {AMM_COMPARISON.map((row) => (
                  <div
                    key={row.venue}
                    style={{
                      padding: "12px 15px",
                      borderRadius: 14,
                      background: row.highlight
                        ? "linear-gradient(135deg, rgba(20, 241, 149, 0.14), rgba(34, 211, 238, 0.12))"
                        : "rgba(6, 10, 20, 0.68)",
                      border: row.highlight
                        ? "1px solid rgba(20, 241, 149, 0.5)"
                        : "1px solid rgba(148, 163, 184, 0.16)",
                    }}
                  >
                    <div className="between wrap" style={{ marginBottom: 4 }}>
                      <strong
                        style={{
                          fontSize: 14,
                          color: row.highlight ? "var(--mint)" : "var(--fg)",
                        }}
                      >
                        {row.venue}
                      </strong>
                      <span
                        className={`badge ${row.highlight ? "badge-finalized" : ""}`}
                        style={{ fontSize: 11 }}
                      >
                        {row.resolution}
                      </span>
                    </div>
                    <div className="xs muted" style={{ lineHeight: 1.45 }}>
                      {row.problem}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div style={{ display: "grid", gap: 16 }}>
              <div
                style={{
                  borderRadius: 18,
                  overflow: "hidden",
                  border: "1px solid rgba(34, 211, 238, 0.35)",
                  boxShadow: "0 24px 48px -18px rgba(0, 0, 0, 0.8)",
                }}
              >
                <img
                  src="/images/about-pipeline.jpg"
                  alt="Four-stage automated cryptographic settlement pipeline"
                  width={1024}
                  height={576}
                  style={{ width: "100%", height: "auto", display: "block" }}
                />
              </div>

              <div
                className="card"
                style={{
                  padding: 18,
                  background: "rgba(6, 10, 20, 0.78)",
                  borderColor: "rgba(124, 92, 255, 0.35)",
                }}
              >
                <div className="between wrap" style={{ marginBottom: 10 }}>
                  <div className="row" style={{ gap: 8 }}>
                    <img src="/images/icon-shield.webp" alt="" width={24} height={24} />
                    <strong style={{ fontSize: 14 }}>Five Independent Checks</strong>
                  </div>
                  <Link href="/verify" className="xs" style={{ color: "var(--accent-2)" }}>
                    Try live verifier →
                  </Link>
                </div>
                <div style={{ display: "grid", gap: 6 }}>
                  {FIVE_CHECKS.map((c) => (
                    <div key={c.name} className="xs muted" style={{ lineHeight: 1.45 }}>
                      <span className="mono" style={{ color: "var(--mint)", fontWeight: 700 }}>
                        {c.n}. {c.name}
                      </span>{" "}
                      — {c.desc}
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
