"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { PublicKey } from "@solana/web3.js";
import { getAssociatedTokenAddressSync } from "@solana/spl-token";
import {
  applyRule,
  hashEvidence,
  readingFromValue,
  signAttestation,
  valueFromEvidence,
} from "@verdict/core";
import { PmAmmClient } from "@pm-amm/sdk";
import { Modal } from "@/components/Modal";
import { useBurner } from "@/lib/burner";
import { COLLATERAL_MINT, PM_AMM_PROGRAM_ID, explorerAccount, explorerTx } from "@/lib/constants";
import { computeMarketMetrics, computeSwapQuote } from "@/lib/pmAmmMath";
import {
  categoryMeta,
  decodeOnchainName,
  detectMarketCategory,
  fmtDateUtc,
  fmtDurationCompact,
  shortKey,
  stateClass,
} from "@/lib/specsClient";
import {
  decodeSpec,
  disputeIx,
  disputePda,
  fetchAttestation,
  finalizeIx,
  postAttestationIx,
  specPda,
  STATE_LABEL,
  type OnchainAttestation,
  type OnchainSpec,
} from "@/lib/verdict";

const errMsg = (e: unknown): string => (e instanceof Error ? e.message : String(e));

export function MarketView({ address }: { address: string }) {
  const { connection, client, publicKey, keypair, send, usdc, sol, busy, fund } = useBurner();
  const marketKey = useMemo(() => new PublicKey(address), [address]);
  const read = useMemo(
    () => PmAmmClient.readOnly(connection, PM_AMM_PROGRAM_ID, COLLATERAL_MINT),
    [connection]
  );

  const [spec, setSpec] = useState<OnchainSpec | null>(null);
  const [market, setMarket] = useState<any>(null);
  const [attestation, setAttestation] = useState<OnchainAttestation | null>(null);
  const [specJson, setSpecJson] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [txSig, setTxSig] = useState<string | null>(null);
  const [amount, setAmount] = useState("10");
  const [now, setNow] = useState(0);
  const [actionBusy, setActionBusy] = useState(false);
  const [copiedHash, setCopiedHash] = useState(false);

  // Evidence Inspector Modal state
  const [evidenceOpen, setEvidenceOpen] = useState(false);
  const [evidenceText, setEvidenceText] = useState<string | null>(null);
  const [evidenceLoading, setEvidenceLoading] = useState(false);
  const [yesBal, setYesBal] = useState(0);
  const [noBal, setNoBal] = useState(0);
  const [disputeTx, setDisputeTx] = useState<string | null>(null);

  const load = useCallback(async () => {
    let info;
    try {
      info = await connection.getAccountInfo(specPda(marketKey));
    } catch (e) {
      setError(`RPC error: ${errMsg(e)}`);
      setLoading(false);
      return;
    }
    if (!info) {
      setError("Spec account not found for this market");
      setLoading(false);
      return;
    }
    const s = decodeSpec(specPda(marketKey), info.data);
    const m = await read.fetchMarket(marketKey).catch(() => null);
    const att = await fetchAttestation(connection, marketKey);

    let json: any = null;
    try {
      const local = localStorage.getItem(`verdict:spec:${s.specHash}`);
      if (local) json = JSON.parse(local);
    } catch {
      // ignore
    }
    if (!json) {
      try {
        const index = (await fetch("/specs/index.json").then((r) =>
          r.ok ? r.json() : {}
        )) as Record<string, string>;
        if (index[s.specHash]) {
          json = await fetch(`/specs/${index[s.specHash]}`).then((r) => r.json());
        }
      } catch {
        // spec stays null; on-chain name is used instead
      }
    }
    setSpec(s);
    setMarket(m);
    setAttestation(att);
    setSpecJson(json);
    if (s.state === 2) {
      const sigs = await connection
        .getSignaturesForAddress(disputePda(marketKey), { limit: 1 })
        .catch(() => []);
      setDisputeTx(sigs[0]?.signature ?? null);
    } else {
      setDisputeTx(null);
    }
    if (m && publicKey) {
      const readAta = async (mint: PublicKey) => {
        try {
          const ata = getAssociatedTokenAddressSync(mint, publicKey);
          const b = await connection.getTokenAccountBalance(ata);
          return b.value.uiAmount ?? 0;
        } catch {
          return 0;
        }
      };
      const [yb, nb] = await Promise.all([readAta(m.yesMint), readAta(m.noMint)]);
      setYesBal(yb);
      setNoBal(nb);
    }
    setError(null);
    setLoading(false);
  }, [connection, marketKey, publicKey, read]);

  useEffect(() => {
    void load();
    const id = setInterval(() => void load(), 15_000);
    return () => clearInterval(id);
  }, [load]);

  useEffect(() => {
    setNow(Math.floor(Date.now() / 1000));
    const id = setInterval(() => setNow(Math.floor(Date.now() / 1000)), 1000);
    return () => clearInterval(id);
  }, []);

  const isResolver = Boolean(spec && publicKey && spec.resolver.equals(publicKey));
  const endTs = market ? Number(market.endTs?.toString?.() ?? 0) : spec?.resolveAt ?? 0;
  const tradingOpen = Boolean(spec && spec.state === 0 && now < endTs && (market?.lZero ?? 0) > 0);
  const windowOpen = Boolean(
    attestation && spec && now < attestation.postedAt + spec.disputeSecs
  );
  const windowClosed = Boolean(
    attestation && spec && now >= attestation.postedAt + spec.disputeSecs
  );
  const canAttest = Boolean(
    spec && spec.state === 0 && now >= spec.resolveAt && isResolver && specJson
  );
  const canFinalize = Boolean(spec && spec.state === 1 && windowClosed);
  const canDispute = Boolean(spec && spec.state === 1 && windowOpen && publicKey);
  const winningBal = market ? (market.winningSide === 1 ? yesBal : noBal) : 0;

  const metrics = useMemo(() => computeMarketMetrics(market, now), [market, now]);
  const parsedAmount = Number(amount);
  const quoteYes = useMemo(
    () => computeSwapQuote(metrics, parsedAmount, "yes"),
    [metrics, parsedAmount]
  );
  const quoteNo = useMemo(
    () => computeSwapQuote(metrics, parsedAmount, "no"),
    [metrics, parsedAmount]
  );

  async function run(action: () => Promise<string | void>, label: string) {
    setError(null);
    setActionBusy(true);
    try {
      const sig = await action();
      if (typeof sig === "string") setTxSig(sig);
      await load();
    } catch (e) {
      const msg = errMsg(e);
      setError(
        `${label}: ${
          /Insufficient user token balance|InsufficientBalance|0x1776/i.test(msg)
            ? "this wallet has no winning tokens in this market"
            : msg
        }`
      );
    } finally {
      setActionBusy(false);
    }
  }

  const trade = (side: "yes" | "no") =>
    run(async () => {
      if (!client || !publicKey) throw new Error("burner is not ready");
      const micro = Math.round(Number(amount) * 1_000_000);
      if (!Number.isFinite(micro) || micro < 1_000) throw new Error("amount is too small");
      if (micro > usdc * 1_000_000) throw new Error("not enough mUSDC — press Fund");
      return client.send.swap(
        marketKey,
        side === "yes" ? "usdcToYes" : "usdcToNo",
        micro,
        0
      );
    }, "swap");

  const claim = () => {
    if (!market) return;
    const bal = market.winningSide === 1 ? yesBal : noBal;
    if (bal <= 0) {
      setError("This wallet has no winning tokens in this market — nothing to claim.");
      return;
    }
    void run(async () => {
      if (!client) throw new Error("burner is not ready");
      return client.send.claimWinnings(marketKey);
    }, "claim");
  };

  const attestNow = () =>
    run(async () => {
      if (!spec || !specJson || !publicKey || !keypair) throw new Error("not ready");
      const res = await fetch("/api/metric", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ url: specJson.source.url }),
      });
      const data = (await res.json()) as { ok?: boolean; error?: string; raw?: string };
      if (!data.ok || !data.raw) throw new Error(data.error ?? "metric fetch failed");
      const bytes = Uint8Array.from(Buffer.from(data.raw, "base64"));
      const value = valueFromEvidence(specJson, bytes);
      const reading = readingFromValue(value);
      const outcome = applyRule(reading, specJson.rule);
      const evidenceHash = hashEvidence(bytes);
      const payload = {
        market: marketKey.toBase58(),
        specHash: spec.specHash,
        reading,
        outcome,
        evidenceHash,
        postedAt: Math.floor(Date.now() / 1000),
      };
      const privateKeyHex = Buffer.from(keypair.secretKey).subarray(0, 32).toString("hex");
      const signature = await signAttestation(payload, privateKeyHex);
      const file = {
        expectedSpecHash: spec.specHash,
        payload,
        signature,
        resolverPublicKey: Buffer.from(publicKey.toBytes()).toString("hex"),
      };
      localStorage.setItem(`verdict:evidence:${evidenceHash}`, data.raw);
      await fetch("/api/evidence", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ hash: evidenceHash, rawBase64: data.raw, attestation: file }),
      }).catch(() => null);
      const ix = postAttestationIx({
        market: marketKey,
        spec: spec.address,
        resolver: publicKey,
        reading: BigInt(reading),
        outcome,
        evidenceHash: Buffer.from(evidenceHash, "hex"),
      });
      return send([ix]);
    }, "attest");

  const finalize = () =>
    run(async () => {
      if (!spec) throw new Error("not ready");
      return send([finalizeIx({ market: marketKey, spec: spec.address, resolver: spec.resolver })]);
    }, "finalize");

  const dispute = () =>
    run(async () => {
      if (!spec || !publicKey) throw new Error("not ready");
      const reasonHash = new Uint8Array(32);
      crypto.getRandomValues(reasonHash);
      return send([
        disputeIx({
          market: marketKey,
          spec: spec.address,
          disputer: publicKey,
          reasonHash,
        }),
      ]);
    }, "dispute");

  const openEvidenceInspector = async () => {
    if (!attestation) return;
    setEvidenceOpen(true);
    setEvidenceLoading(true);
    setEvidenceText(null);
    try {
      const local = localStorage.getItem(`verdict:evidence:${attestation.evidenceHash}`);
      if (local) {
        const decoded = Buffer.from(local, "base64").toString("utf8");
        try {
          setEvidenceText(JSON.stringify(JSON.parse(decoded), null, 2));
        } catch {
          setEvidenceText(decoded);
        }
        return;
      }
      const res = await fetch(`/api/evidence?hash=${attestation.evidenceHash}`);
      if (res.ok) {
        const txt = await res.text();
        try {
          setEvidenceText(JSON.stringify(JSON.parse(txt), null, 2));
        } catch {
          setEvidenceText(txt);
        }
      } else {
        setEvidenceText("Evidence file was not persisted on this server yet.");
      }
    } finally {
      setEvidenceLoading(false);
    }
  };

  if (loading) {
    return (
      <div className="card" style={{ marginTop: 32, padding: 36 }}>
        <div className="row">
          <span className="dot pulse" />
          <span>Loading market state and pm-AMM pool reserves…</span>
        </div>
      </div>
    );
  }

  if (!spec || !market) {
    return (
      <div className="card" style={{ marginTop: 32 }}>
        <div className="notice error">{error ?? "Market not found"}</div>
        <Link className="btn" href="/" style={{ marginTop: 16 }}>
          Back to markets
        </Link>
      </div>
    );
  }

  const question =
    specJson?.question ?? decodeOnchainName(market.name) ?? `Market ${address.slice(0, 6)}`;
  const cat = detectMarketCategory(specJson);
  const meta = categoryMeta(cat);
  const yesPct = Math.round(metrics.yesProb * 1000) / 10;
  const noPct = Math.round(metrics.noProb * 1000) / 10;

  const disputeRemaining = attestation
    ? Math.max(0, attestation.postedAt + spec.disputeSecs - now)
    : 0;
  const disputeProgressPct =
    attestation && spec.disputeSecs > 0
      ? Math.min(100, Math.max(0, ((now - attestation.postedAt) / spec.disputeSecs) * 100))
      : 0;

  const step1Done = true;
  const step2Done = now >= endTs || spec.state > 0;
  const step3State =
    spec.state === 2
      ? "disputed"
      : spec.state >= 3
        ? "done"
        : spec.state === 1
          ? "current"
          : step2Done
            ? "current"
            : "pending";
  const step4State = spec.state === 3 ? "done" : spec.state === 2 ? "disputed" : "pending";

  const copySpecHash = async () => {
    await navigator.clipboard.writeText(spec.specHash).catch(() => null);
    setCopiedHash(true);
    setTimeout(() => setCopiedHash(false), 1600);
  };

  return (
    <>
      <section style={{ paddingTop: 28, paddingBottom: 14 }}>
        <Link href="/" className="small muted">
          ← All Markets
        </Link>

        <div className="between wrap" style={{ marginTop: 14, alignItems: "flex-start", gap: 18 }}>
          <div className="row" style={{ alignItems: "flex-start", gap: 16, maxWidth: 820 }}>
            <div className="market-icon-badge" style={{ width: 56, height: 56, borderRadius: 16 }}>
              <img src={meta.icon} alt={meta.label} width={42} height={42} />
            </div>
            <div>
              <div className="row wrap" style={{ gap: 8, marginBottom: 8 }}>
                <span className="xs" style={{ fontWeight: 700, color: "var(--accent-2)" }}>
                  {meta.label}
                </span>
                <span className="xs muted">·</span>
                <a
                  href={explorerAccount(address)}
                  target="_blank"
                  rel="noreferrer"
                  className="xs mono muted"
                >
                  market {shortKey(address)} ↗
                </a>
              </div>
              <h1 style={{ margin: 0, fontSize: "clamp(24px, 3vw, 34px)", lineHeight: 1.18 }}>
                {question}
              </h1>
              <p className="muted small" style={{ margin: "10px 0 0" }}>
                {spec.state === 3
                  ? `Resolved ${market.winningSide === 1 ? "YES" : "NO"} on-chain via PDA CPI`
                  : tradingOpen
                    ? `Trading closes ${fmtDateUtc(endTs)} (${fmtDurationCompact(endTs - now)} left)`
                    : `Trading closed at ${fmtDateUtc(endTs)}`}
              </p>
            </div>
          </div>

          <div className="row">
            <span className={`badge badge-${stateClass(spec.state)}`} style={{ padding: "7px 14px" }}>
              {STATE_LABEL[spec.state] ?? "Open"}
            </span>
            <Link href={`/verify?market=${address}`} className="btn btn-outline-gradient btn-sm">
              Verify Proof
            </Link>
          </div>
        </div>

        {/* 4-Stage Lifecycle Stepper */}
        <div className="stepper">
          <div className={`step-node ${step1Done ? "done" : ""}`}>
            <span className="step-kicker">01 · Initialized</span>
            <span className="step-title">Authority = PDA</span>
          </div>
          <div className={`step-node ${step2Done ? "done" : "current"}`}>
            <span className="step-kicker">02 · pm-AMM Market</span>
            <span className="step-title">{tradingOpen ? "Trading Active" : "Trading Closed"}</span>
          </div>
          <div className={`step-node ${step3State === "pending" ? "" : step3State}`}>
            <span className="step-kicker">03 · Attestation</span>
            <span className="step-title">
              {spec.state === 2
                ? "Disputed"
                : attestation
                  ? `Posted (${attestation.outcome === 1 ? "YES" : "NO"})`
                  : "Awaiting Metric"}
            </span>
          </div>
          <div className={`step-node ${step4State === "pending" ? "" : step4State}`}>
            <span className="step-kicker">04 · Settlement</span>
            <span className="step-title">
              {spec.state === 3
                ? `Finalized: ${market.winningSide === 1 ? "YES" : "NO"}`
                : spec.state === 2
                  ? "Frozen (Arbitration)"
                  : "Pending Finalize"}
            </span>
          </div>
        </div>
      </section>

      {error && (
        <div className="notice error" style={{ marginBottom: 16 }}>
          {error}
        </div>
      )}
      {txSig && (
        <div className="notice success" style={{ marginBottom: 16 }}>
          Transaction confirmed on Solana devnet:{" "}
          <a href={explorerTx(txSig)} target="_blank" rel="noreferrer" className="mono">
            {txSig.slice(0, 16)}… ↗
          </a>
        </div>
      )}

      <div className="grid grid-2">
        <div className="grid" style={{ alignContent: "start" }}>
          {/* Trade / Claim Terminal */}
          <div className="card">
            <div className="between wrap" style={{ marginBottom: 16 }}>
              <div>
                <h3 style={{ margin: 0 }}>Trade pm-AMM</h3>
                <div className="xs muted" style={{ marginTop: 2 }}>
                  YES pool {metrics.yesPoolUsdc.toFixed(2)} · NO pool{" "}
                  {metrics.noPoolUsdc.toFixed(2)} mUSDC
                </div>
              </div>
              <div className="row" style={{ gap: 10 }}>
                <span className="badge badge-finalized">YES {yesPct.toFixed(1)}%</span>
                <span className="badge badge-disputed">NO {noPct.toFixed(1)}%</span>
              </div>
            </div>

            <div className="prob-track" style={{ height: 10, marginBottom: 18 }}>
              <div className="prob-fill-yes" style={{ width: `${yesPct}%` }} />
            </div>

            {tradingOpen ? (
              <>
                <div className="between wrap" style={{ marginBottom: 10 }}>
                  <label className="small muted" style={{ fontWeight: 600 }}>
                    Collateral Amount (mUSDC)
                  </label>
                  <span className="small muted">
                    Balance: <b style={{ color: "var(--mint)" }}>{usdc.toFixed(2)} mUSDC</b>
                  </span>
                </div>

                <div className="row wrap" style={{ gap: 10 }}>
                  <input
                    className="input mono"
                    style={{ maxWidth: 160, fontSize: 16, fontWeight: 700 }}
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                    inputMode="decimal"
                  />
                  <div className="preset-row">
                    {["5", "10", "25", "50"].map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        className={`preset-pill ${amount === preset ? "active" : ""}`}
                        onClick={() => setAmount(preset)}
                      >
                        {preset} mUSDC
                      </button>
                    ))}
                  </div>
                </div>

                <div className="grid grid-2-eq" style={{ marginTop: 16, gap: 12 }}>
                  <div
                    style={{
                      padding: 14,
                      borderRadius: 14,
                      background: "rgba(20, 241, 149, 0.05)",
                      border: "1px solid rgba(20, 241, 149, 0.22)",
                    }}
                  >
                    <button
                      type="button"
                      className="btn btn-yes"
                      style={{ width: "100%" }}
                      disabled={actionBusy || busy || !client}
                      onClick={() => void trade("yes")}
                    >
                      Buy YES
                    </button>
                    <div className="between xs muted" style={{ marginTop: 10 }}>
                      <span>Est. shares</span>
                      <span className="mono" style={{ color: "var(--mint)" }}>
                        {quoteYes ? `~${quoteYes.sharesOut.toFixed(2)} YES` : "—"}
                      </span>
                    </div>
                  </div>

                  <div
                    style={{
                      padding: 14,
                      borderRadius: 14,
                      background: "rgba(244, 63, 94, 0.05)",
                      border: "1px solid rgba(244, 63, 94, 0.22)",
                    }}
                  >
                    <button
                      type="button"
                      className="btn btn-no"
                      style={{ width: "100%" }}
                      disabled={actionBusy || busy || !client}
                      onClick={() => void trade("no")}
                    >
                      Buy NO
                    </button>
                    <div className="between xs muted" style={{ marginTop: 10 }}>
                      <span>Est. shares</span>
                      <span className="mono" style={{ color: "#fda4af" }}>
                        {quoteNo ? `~${quoteNo.sharesOut.toFixed(2)} NO` : "—"}
                      </span>
                    </div>
                  </div>
                </div>

                <p className="xs muted" style={{ marginTop: 14, marginBottom: 0 }}>
                  2% fee on the USDC leg, split equally between the pm-AMM DAO and the market
                  creator. Winning shares redeem 1:1 for mUSDC after finality.
                </p>
                {(yesBal > 0 || noBal > 0) && (
                  <div
                    className="between wrap xs"
                    style={{
                      marginTop: 12,
                      padding: "9px 12px",
                      borderRadius: 10,
                      background: "rgba(255, 255, 255, 0.03)",
                      border: "1px solid var(--border)",
                    }}
                  >
                    <span className="muted">Your position in this market:</span>
                    <span className="mono" style={{ fontWeight: 700 }}>
                      <span style={{ color: "var(--mint)" }}>{yesBal.toFixed(2)} YES</span>
                      {" · "}
                      <span style={{ color: "#fda4af" }}>{noBal.toFixed(2)} NO</span>
                    </span>
                  </div>
                )}
                {usdc < 10 && (
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    style={{ marginTop: 14 }}
                    onClick={() => void fund()}
                    disabled={busy}
                  >
                    Get mUSDC from the faucet
                  </button>
                )}
              </>
            ) : spec.state === 3 ? (
              <div
                style={{
                  padding: 18,
                  borderRadius: 16,
                  background: "rgba(20, 241, 149, 0.07)",
                  border: "1px solid rgba(20, 241, 149, 0.3)",
                }}
              >
                <div style={{ fontWeight: 700, fontSize: 16, color: "var(--mint)" }}>
                  Settled on-chain: {market.winningSide === 1 ? "YES" : "NO"} wins
                </div>
                <p className="muted small" style={{ margin: "6px 0 14px" }}>
                  The market is resolved. Winning tokens redeem for 1 mUSDC each directly from the
                  market vault.
                </p>
                {winningBal > 0 ? (
                  <button
                    type="button"
                    className="btn btn-luminous"
                    disabled={actionBusy || busy || !client}
                    onClick={() => void claim()}
                  >
                    Claim {winningBal.toFixed(2)} mUSDC
                  </button>
                ) : (
                  <p className="muted small" style={{ margin: 0 }}>
                    No winning position in this market — nothing to claim.
                  </p>
                )}
              </div>
            ) : (
              <div className="notice info">
                Trading is closed. The market awaits oracle attestation and completion of the
                dispute window before CPI finality.
              </div>
            )}
          </div>

          {/* Resolution & Dispute Card */}
          <div className="card">
            <div className="between wrap" style={{ marginBottom: 14 }}>
              <div className="row" style={{ gap: 10 }}>
                <img src="/images/icon-shield.webp" alt="" width={28} height={28} />
                <h3 style={{ margin: 0 }}>Resolution &amp; Escrow</h3>
              </div>
              {attestation && (
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => void openEvidenceInspector()}
                >
                  Inspect Evidence
                </button>
              )}
            </div>

            {spec.state === 0 && (
              <p className="muted small" style={{ marginTop: 0 }}>
                {now >= spec.resolveAt
                  ? isResolver
                    ? "Deadline passed. Publish the signed attestation to start the dispute window."
                    : `Deadline passed. Resolver ${shortKey(spec.resolver.toBase58())} or keeper will post the attestation.`
                  : `Attestation opens in ${fmtDurationCompact(spec.resolveAt - now)} (${fmtDateUtc(spec.resolveAt)}).`}
              </p>
            )}

            {attestation && (
              <div
                style={{
                  padding: 16,
                  borderRadius: 14,
                  background: "rgba(7, 10, 18, 0.72)",
                  border: "1px solid var(--border)",
                  display: "grid",
                  gap: 10,
                }}
              >
                <div className="between wrap">
                  <div className="row">
                    <span className="small muted">Attested Outcome:</span>
                    <span
                      className={`badge ${
                        attestation.outcome === 1 ? "badge-finalized" : "badge-disputed"
                      }`}
                    >
                      {attestation.outcome === 1 ? "YES" : "NO"}
                    </span>
                  </div>
                  <div className="small">
                    Reading:{" "}
                    <b className="mono" style={{ color: "var(--accent-2)" }}>
                      {attestation.reading / 1_000_000}
                    </b>
                  </div>
                </div>

                <div className="between wrap xs muted">
                  <span>Posted: {fmtDateUtc(attestation.postedAt)}</span>
                  <span className="mono">Signer: {shortKey(attestation.signer.toBase58())}</span>
                </div>

                <div className="between wrap xs">
                  <span className="muted">
                    Evidence hash:{" "}
                    <a
                      href={`/api/evidence?hash=${attestation.evidenceHash}`}
                      target="_blank"
                      rel="noreferrer"
                      className="mono"
                      style={{ color: "var(--accent-2)" }}
                    >
                      {attestation.evidenceHash.slice(0, 14)}… ↗
                    </a>
                  </span>
                  <span className={windowOpen ? "" : "muted"} style={{ fontWeight: 600 }}>
                    {windowOpen
                      ? `Dispute window: ${fmtDurationCompact(disputeRemaining)} left`
                      : "Dispute window closed"}
                  </span>
                </div>

                <div className="prob-track" style={{ height: 6, background: "rgba(148,163,184,0.16)" }}>
                  <div
                    style={{
                      width: `${spec.state === 2 ? 100 : disputeProgressPct}%`,
                      height: "100%",
                      background:
                        spec.state === 2
                          ? "var(--no)"
                          : "linear-gradient(90deg, var(--amber), var(--mint))",
                    }}
                  />
                </div>
              </div>
            )}

            <div className="row wrap" style={{ marginTop: 16 }}>
              {canAttest && (
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={actionBusy || busy}
                  onClick={() => void attestNow()}
                >
                  Publish attestation
                </button>
              )}
              {canFinalize && (
                <button
                  type="button"
                  className="btn btn-luminous"
                  disabled={actionBusy || busy}
                  onClick={() => void finalize()}
                >
                  Finalize resolution
                </button>
              )}
              {canDispute && (
                <button
                  type="button"
                  className="btn btn-no"
                  disabled={actionBusy || busy}
                  onClick={() => void dispute()}
                >
                  Dispute (bond 2×)
                </button>
              )}
              {spec.state === 2 && (
                <>
                  <span className="badge badge-disputed">Disputed — arbitration pending</span>
                  {disputeTx && (
                    <a
                      className="btn btn-outline-gradient btn-sm"
                      href={explorerTx(disputeTx)}
                      target="_blank"
                      rel="noreferrer"
                    >
                      Dispute tx on Solscan ↗
                    </a>
                  )}
                </>
              )}
            </div>
          </div>
        </div>

        {/* Right Column: Spec & Burner Wallet */}
        <div className="grid" style={{ alignContent: "start" }}>
          <div className="card">
            <div className="between" style={{ marginBottom: 14 }}>
              <h3 style={{ margin: 0 }}>Resolution Spec</h3>
              <span className="badge">RFC 8785 JCS</span>
            </div>

            <div style={{ display: "grid", gap: 12 }} className="small">
              <div>
                <div className="xs muted">Source Endpoint</div>
                <div style={{ fontWeight: 600, marginTop: 2 }}>
                  {specJson?.source?.kind ?? "—"} ·{" "}
                  {specJson?.source?.url
                    ? (() => {
                        try {
                          return new URL(specJson.source.url).hostname;
                        } catch {
                          return "custom";
                        }
                      })()
                    : "unknown host"}
                </div>
              </div>

              <div>
                <div className="xs muted">Deterministic Rule</div>
                <div className="mono" style={{ marginTop: 2, color: "var(--accent-2)" }}>
                  {specJson?.source?.pick ?? "$"} {specJson?.rule?.op ?? "—"}{" "}
                  {specJson?.rule?.threshold ?? "—"} (scale {specJson?.source?.scale ?? 1})
                </div>
              </div>

              <div className="grid grid-2-eq" style={{ gap: 10 }}>
                <div>
                  <div className="xs muted">Resolve At</div>
                  <div style={{ marginTop: 2 }}>{fmtDateUtc(spec.resolveAt)}</div>
                </div>
                <div>
                  <div className="xs muted">Dispute Window</div>
                  <div style={{ marginTop: 2 }}>
                    {spec.disputeSecs}s · {(Number(spec.bond) / 1e9).toFixed(3)} SOL bond
                  </div>
                </div>
              </div>

              <div>
                <div className="between xs muted" style={{ marginBottom: 4 }}>
                  <span>On-Chain Spec Hash (SHA-256)</span>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    style={{ padding: "2px 8px", fontSize: 11 }}
                    onClick={() => void copySpecHash()}
                  >
                    {copiedHash ? "Copied ✓" : "Copy"}
                  </button>
                </div>
                <div className="code-box mono xs" style={{ wordBreak: "break-all" }}>
                  {spec.specHash}
                </div>
              </div>
            </div>
          </div>

          <div className="card">
            <div className="between" style={{ marginBottom: 8 }}>
              <h3 style={{ margin: 0 }}>Burner Wallet</h3>
              <span className="dot pulse" />
            </div>
            <p className="small" style={{ margin: "6px 0" }}>
              <span className="mono">{publicKey ? shortKey(publicKey.toBase58()) : "…"}</span> ·{" "}
              <b>{sol.toFixed(3)} SOL</b> · <b style={{ color: "var(--mint)" }}>{usdc.toFixed(2)} mUSDC</b>
            </p>
            <p className="xs muted" style={{ marginBottom: 14, lineHeight: 1.55 }}>
              Ephemeral devnet wallet auto-created in your browser and funded via sponsored faucet.
              No extension or sign-up required.
            </p>
            <button
              type="button"
              className="btn btn-outline-gradient btn-sm"
              onClick={() => void fund()}
              disabled={busy}
            >
              {busy ? "Requesting faucet…" : "Top up SOL & mUSDC"}
            </button>
          </div>
        </div>
      </div>

      <Modal
        open={evidenceOpen}
        onClose={() => setEvidenceOpen(false)}
        title="Raw Upstream Evidence"
        subtitle={
          attestation
            ? `SHA-256 commitment ${attestation.evidenceHash.slice(0, 16)}…`
            : undefined
        }
      >
        <div style={{ display: "grid", gap: 14 }}>
          {evidenceLoading ? (
            <div className="small muted">Fetching raw bytes…</div>
          ) : (
            <pre className="code-box mono" style={{ maxHeight: 280, margin: 0 }}>
              {evidenceText}
            </pre>
          )}
          <div className="between wrap">
            <Link
              href={`/verify?market=${address}`}
              className="btn btn-primary btn-sm"
              onClick={() => setEvidenceOpen(false)}
            >
              Run 5-Check Browser Verification →
            </Link>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => setEvidenceOpen(false)}
            >
              Close
            </button>
          </div>
        </div>
      </Modal>
    </>
  );
}
