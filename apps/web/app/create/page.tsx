"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import {
  createAssociatedTokenAccountIdempotentInstruction,
  createTransferInstruction,
  getAssociatedTokenAddressSync,
} from "@solana/spl-token";
import { applyRule, hashSpec, parseSpec, readingFromValue, valueFromEvidence } from "@verdict/core";
import { useBurner } from "@/lib/burner";
import { COLLATERAL_MINT } from "@/lib/constants";
import {
  authorityPda,
  createMarketIx,
  depositLiquidityIx,
  lpPositionPda,
  marketPda,
  metadataPda,
  noMintPda,
  pdaAta,
  specPda,
  vaultPda,
  yesMintPda,
} from "@/lib/verdict";

type Template = "funding" | "price" | "custom";

const TEMPLATES: { id: Template; title: string; badge: string; icon: string; description: string }[] = [
  {
    id: "funding",
    title: "Funding rate",
    badge: "Perps Native",
    icon: "/images/icon-funding.webp",
    description: "Binance SOL-PERP funding rate at expiry, e.g. ≥ 0.01% per 8h.",
  },
  {
    id: "price",
    title: "SOL price",
    badge: "Spot Oracle",
    icon: "/images/icon-price.webp",
    description: "SOL/USD from CoinGecko, e.g. ≥ $150 at expiry.",
  },
  {
    id: "custom",
    title: "Custom JSON",
    badge: "Any API",
    icon: "/images/icon-json.webp",
    description: "Any HTTPS JSON API, a dot path and a threshold.",
  },
];

const DEFAULTS: Record<
  Template,
  { question: string; url: string; pick: string; scale: string; threshold: string }
> = {
  funding: {
    question: "Will SOL-PERP funding be at least 0.01% at expiry?",
    url: "https://fapi.binance.com/fapi/v1/premiumIndex?symbol=SOLUSDT",
    pick: "lastFundingRate",
    scale: "100",
    threshold: "0.01",
  },
  price: {
    question: "Will SOL be at least $150 at expiry?",
    url: "https://api.coingecko.com/api/v3/simple/price?ids=solana&vs_currencies=usd",
    pick: "solana.usd",
    scale: "1",
    threshold: "150",
  },
  custom: {
    question: "Will the metric be at least the threshold at expiry?",
    url: "",
    pick: "",
    scale: "1",
    threshold: "1",
  },
};

export default function CreatePage() {
  const router = useRouter();
  const { keypair, publicKey, send, usdc, busy, fund } = useBurner();
  const [template, setTemplate] = useState<Template>("funding");
  const [form, setForm] = useState({ ...DEFAULTS.funding });
  const [op, setOp] = useState<"gte" | "lte" | "eq">("gte");
  const [minutes, setMinutes] = useState("60");
  const [disputeSecs, setDisputeSecs] = useState("300");
  const [initialPriceBps, setInitialPriceBps] = useState("5000");
  const [liquidity, setLiquidity] = useState("50");
  const [bondSol, setBondSol] = useState("0.005");
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);

  const [previewBusy, setPreviewBusy] = useState(false);
  const [previewResult, setPreviewResult] = useState<{
    value: number;
    outcome: 0 | 1;
  } | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [mountedNow, setMountedNow] = useState<number | null>(null);

  useEffect(() => {
    setMountedNow(Math.floor(Date.now() / 1000));
  }, []);

  const up = (patch: Partial<typeof form>) => {
    setForm((f) => ({ ...f, ...patch }));
    setPreviewResult(null);
  };

  const selectTemplate = (id: Template) => {
    setTemplate(id);
    setForm({ ...DEFAULTS[id] });
    setPreviewResult(null);
    setPreviewError(null);
  };

  const estimateHash = useMemo(() => {
    if (mountedNow === null) return null;
    try {
      const resolveAt = mountedNow + Number(minutes) * 60;
      const draft = {
        v: 1 as const,
        market: "11111111111111111111111111111111",
        question: form.question,
        source: {
          kind: template === "funding" ? ("funding" as const) : ("http-json" as const),
          url: form.url,
          pick: form.pick || undefined,
          scale: Number(form.scale) || 1,
          at: new Date(resolveAt * 1000).toISOString(),
        },
        rule: { op, threshold: Number(form.threshold) },
        disputeSecs: Number(disputeSecs),
      };
      parseSpec(draft);
      return hashSpec(draft as any);
    } catch {
      return null;
    }
  }, [mountedNow, form, template, op, minutes, disputeSecs]);

  async function testMetricSource() {
    setPreviewBusy(true);
    setPreviewError(null);
    setPreviewResult(null);
    try {
      const res = await fetch("/api/metric", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ url: form.url }),
      });
      const data = (await res.json()) as { ok?: boolean; error?: string; raw?: string };
      if (!data.ok || !data.raw) throw new Error(data.error ?? "Failed to fetch metric");
      const bytes = Uint8Array.from(Buffer.from(data.raw, "base64"));
      const draftSpec = parseSpec({
        v: 1,
        market: "11111111111111111111111111111111",
        question: form.question || "Preview",
        source: {
          kind: template === "funding" ? "funding" : "http-json",
          url: form.url,
          pick: form.pick || undefined,
          scale: Number(form.scale) || 1,
          at: new Date(Date.now() + 600_000).toISOString(),
        },
        rule: { op, threshold: Number(form.threshold) },
        disputeSecs: Number(disputeSecs) || 300,
      });
      const val = valueFromEvidence(draftSpec, bytes);
      const reading = readingFromValue(val);
      const outcome = applyRule(reading, draftSpec.rule);
      setPreviewResult({ value: val, outcome });
    } catch (err) {
      setPreviewError(err instanceof Error ? err.message : String(err));
    } finally {
      setPreviewBusy(false);
    }
  }

  async function create() {
    if (!keypair || !publicKey) return;
    setError(null);
    setCreating(true);
    setStatus("Computing the spec…");
    try {
      if (Number(minutes) <= 5) throw new Error("deadline must be more than 5 minutes away");
      if (Number(disputeSecs) < 60 || Number(disputeSecs) > 604800) {
        throw new Error("dispute window must be between 60 and 604800 seconds");
      }
      const chainNow = Math.floor(Date.now() / 1000);
      const endTs = chainNow + Number(minutes) * 60;
      const marketId = BigInt(Date.now());
      const market = marketPda(marketId);
      const name = form.question.slice(0, 64);
      const spec = parseSpec({
        v: 1,
        market: market.toBase58(),
        question: form.question,
        source: {
          kind: template === "funding" ? "funding" : "http-json",
          url: form.url,
          pick: form.pick || undefined,
          scale: Number(form.scale) || 1,
          at: new Date(endTs * 1000).toISOString(),
        },
        rule: { op, threshold: Number(form.threshold) },
        disputeSecs: Number(disputeSecs),
      });
      const specHashHex = hashSpec(spec);
      const specHash = Buffer.from(specHashHex, "hex");
      const bond = BigInt(Math.round(Number(bondSol) * 1_000_000_000));
      if (bond <= 0n) throw new Error("resolver bond must be positive");

      setStatus("Creating the pm-AMM market through Verdict…");
      const marketKey = market;
      const specKey = specPda(marketKey);
      const createIx = createMarketIx({
        payer: publicKey,
        marketId,
        specHash,
        name,
        endTs: BigInt(endTs),
        initialPriceBps: Number(initialPriceBps),
        resolveAt: BigInt(endTs),
        disputeSecs: BigInt(disputeSecs),
        resolverBond: bond,
        market: marketKey,
        yesMint: yesMintPda(marketKey),
        noMint: noMintPda(marketKey),
        vault: vaultPda(marketKey),
        yesMetadata: metadataPda(yesMintPda(marketKey)),
        noMetadata: metadataPda(noMintPda(marketKey)),
        spec: specKey,
      });
      await send([createIx], { computeUnits: 500_000 });

      const liquidityMicro = BigInt(Math.round(Number(liquidity) * 1_000_000));
      if (liquidityMicro > 0n) {
        if (BigInt(Math.round(usdc * 1_000_000)) < liquidityMicro) {
          throw new Error("not enough mUSDC for liquidity — press Fund in the header");
        }
        setStatus("Depositing liquidity from the PDA…");
        const burnerAta = getAssociatedTokenAddressSync(COLLATERAL_MINT, publicKey);
        const vault = vaultPda(marketKey);
        const ataCreate = createAssociatedTokenAccountIdempotentInstruction(
          publicKey,
          pdaAta(),
          authorityPda(),
          COLLATERAL_MINT
        );
        const transfer = createTransferInstruction(
          burnerAta,
          pdaAta(),
          publicKey,
          Number(liquidityMicro)
        );
        const deposit = depositLiquidityIx({
          payer: publicKey,
          market: marketKey,
          spec: specKey,
          vault,
          userCollateral: pdaAta(),
          lpPosition: lpPositionPda(marketKey),
          amount: liquidityMicro,
        });
        await send([ataCreate, transfer, deposit], { computeUnits: 900_000 });
      }

      localStorage.setItem(`verdict:spec:${specHashHex}`, JSON.stringify(spec));
      setStatus("Market created. Opening it…");
      router.push(`/market/${marketKey.toBase58()}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setStatus(null);
    } finally {
      setCreating(false);
    }
  }

  const opSymbol = op === "gte" ? "≥" : op === "lte" ? "≤" : "=";

  return (
    <section style={{ paddingTop: 32 }}>
      <Link href="/" className="small muted">
        ← All Markets
      </Link>
      <div className="between wrap" style={{ marginTop: 12, marginBottom: 22 }}>
        <div>
          <span className="eyebrow-pill" style={{ marginBottom: 10 }}>
            Market Creation Studio
          </span>
          <h1 style={{ fontSize: "clamp(28px, 3.6vw, 40px)", letterSpacing: "-.03em", margin: 0 }}>
            Create a <span className="text-gradient">self-settling market</span>
          </h1>
          <p className="muted" style={{ margin: "8px 0 0", maxWidth: 680 }}>
            Pick a template, configure your HTTPS JSON metric and threshold, and deploy a pm-AMM
            pool whose authority is permanently locked to Verdict&apos;s Solana PDA.
          </p>
        </div>
      </div>

      <div className="grid grid-3" style={{ marginBottom: 22 }}>
        {TEMPLATES.map((t) => (
          <button
            key={t.id}
            className={`card template ${template === t.id ? "selected" : ""}`}
            onClick={() => selectTemplate(t.id)}
            type="button"
          >
            <div className="between" style={{ alignItems: "flex-start" }}>
              <div className="row" style={{ gap: 12 }}>
                <div className="market-icon-badge">
                  <img src={t.icon} alt={t.title} width={34} height={34} />
                </div>
                <div>
                  <div className="xs muted" style={{ fontWeight: 700 }}>
                    {t.badge}
                  </div>
                  <div style={{ fontWeight: 800, fontSize: 16 }}>{t.title}</div>
                </div>
              </div>
              {template === t.id && <span className="badge badge-finalized">selected</span>}
            </div>
            <p className="small muted" style={{ margin: "12px 0 0", lineHeight: 1.5 }}>
              {t.description}
            </p>
          </button>
        ))}
      </div>

      {error && (
        <div className="notice error" style={{ marginBottom: 16 }}>
          {error}
        </div>
      )}
      {status && (
        <div className="notice info" style={{ marginBottom: 16 }}>
          {status}
        </div>
      )}

      <div className="grid grid-2">
        <div className="card">
          <h3 style={{ marginTop: 0 }}>1. Question &amp; Oracle Metric</h3>
          <div className="field">
            <label>What is being resolved?</label>
            <textarea
              className="textarea"
              rows={2}
              value={form.question}
              onChange={(e) => up({ question: e.target.value })}
            />
          </div>

          <div className="field" style={{ marginTop: 16 }}>
            <label>Source URL (HTTPS JSON)</label>
            <input
              className="input mono small"
              value={form.url}
              onChange={(e) => up({ url: e.target.value })}
            />
          </div>

          <div className="grid grid-2-eq" style={{ marginTop: 12 }}>
            <div className="field">
              <label>JSON path</label>
              <input
                className="input mono"
                value={form.pick}
                onChange={(e) => up({ pick: e.target.value })}
              />
            </div>
            <div className="field">
              <label>Scale (raw → human)</label>
              <input
                className="input mono"
                value={form.scale}
                onChange={(e) => up({ scale: e.target.value })}
              />
            </div>
          </div>

          <div className="grid grid-2-eq" style={{ marginTop: 12 }}>
            <div className="field">
              <label>Rule</label>
              <select
                className="select"
                value={op}
                onChange={(e) => setOp(e.target.value as "gte" | "lte" | "eq")}
              >
                <option value="gte">≥ (at least)</option>
                <option value="lte">≤ (at most)</option>
                <option value="eq">= (equals)</option>
              </select>
            </div>
            <div className="field">
              <label>Threshold (human units)</label>
              <input
                className="input mono"
                value={form.threshold}
                onChange={(e) => up({ threshold: e.target.value })}
              />
            </div>
          </div>

          <div
            style={{
              marginTop: 18,
              padding: 14,
              borderRadius: 14,
              background: "rgba(7, 10, 18, 0.72)",
              border: "1px solid var(--border)",
            }}
          >
            <div className="between wrap" style={{ gap: 10 }}>
              <div className="small">
                <span className="muted">Rule preview: </span>
                <span className="mono" style={{ color: "var(--accent-2)" }}>
                  ({form.pick || "$"} × {form.scale || 1}) {opSymbol} {form.threshold || 0} → YES
                </span>
              </div>
              <button
                type="button"
                className="btn btn-outline-gradient btn-sm"
                disabled={previewBusy || !form.url}
                onClick={() => void testMetricSource()}
              >
                {previewBusy ? "Checking…" : "Preview live reading"}
              </button>
            </div>

            {previewResult && (
              <div className="notice success" style={{ marginTop: 12 }}>
                Live value: <b className="mono">{previewResult.value}</b> · Would currently resolve:{" "}
                <b>{previewResult.outcome === 1 ? "YES" : "NO"}</b>
              </div>
            )}
            {previewError && (
              <div className="notice error" style={{ marginTop: 12 }}>
                {previewError}
              </div>
            )}
          </div>
        </div>

        <div className="card">
          <h3 style={{ marginTop: 0 }}>2. Market &amp; Pool Setup</h3>
          <div className="grid grid-2-eq">
            <div className="field">
              <label>Deadline (minutes)</label>
              <input
                className="input mono"
                value={minutes}
                onChange={(e) => setMinutes(e.target.value)}
              />
              <div className="preset-row">
                {["15", "60", "1440"].map((m) => (
                  <button
                    key={m}
                    type="button"
                    className={`preset-pill ${minutes === m ? "active" : ""}`}
                    onClick={() => setMinutes(m)}
                  >
                    {m === "1440" ? "24h" : `${m}m`}
                  </button>
                ))}
              </div>
            </div>
            <div className="field">
              <label>Dispute window (seconds)</label>
              <input
                className="input mono"
                value={disputeSecs}
                onChange={(e) => setDisputeSecs(e.target.value)}
              />
              <div className="preset-row">
                {["60", "300", "3600"].map((d) => (
                  <button
                    key={d}
                    type="button"
                    className={`preset-pill ${disputeSecs === d ? "active" : ""}`}
                    onClick={() => setDisputeSecs(d)}
                  >
                    {d === "3600" ? "1h" : `${d}s`}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="grid grid-2-eq" style={{ marginTop: 14 }}>
            <div className="field">
              <label>Initial YES price (bps)</label>
              <input
                className="input mono"
                value={initialPriceBps}
                onChange={(e) => setInitialPriceBps(e.target.value)}
              />
              <div className="preset-row">
                {[
                  ["2500", "25%"],
                  ["5000", "50%"],
                  ["7500", "75%"],
                ].map(([bps, label]) => (
                  <button
                    key={bps}
                    type="button"
                    className={`preset-pill ${initialPriceBps === bps ? "active" : ""}`}
                    onClick={() => setInitialPriceBps(bps)}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
            <div className="field">
              <label>Liquidity (mUSDC)</label>
              <input
                className="input mono"
                value={liquidity}
                onChange={(e) => setLiquidity(e.target.value)}
              />
              <div className="preset-row">
                {["25", "50", "100"].map((liq) => (
                  <button
                    key={liq}
                    type="button"
                    className={`preset-pill ${liquidity === liq ? "active" : ""}`}
                    onClick={() => setLiquidity(liq)}
                  >
                    {liq}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="field" style={{ marginTop: 14 }}>
            <label>Resolver bond (SOL)</label>
            <input
              className="input mono"
              value={bondSol}
              onChange={(e) => setBondSol(e.target.value)}
            />
          </div>

          <div className="xs muted" style={{ marginTop: 12, lineHeight: 1.55 }}>
            The market creator is the resolver in this MVP: your burner posts the attestation and
            reclaims the SOL bond on a clean finalize.
          </div>

          <div className="notice" style={{ marginTop: 14 }}>
            <div className="xs" style={{ fontWeight: 700, marginBottom: 4 }}>
              Spec hash preview (SHA-256 of JCS):
            </div>
            <span className="mono xs" style={{ wordBreak: "break-all" }}>
              {estimateHash ?? "fill the form"}
            </span>
          </div>

          <div className="row wrap" style={{ marginTop: 18 }}>
            <button
              type="button"
              className="btn btn-primary btn-lg"
              disabled={creating || busy || !keypair || !estimateHash}
              onClick={() => void create()}
            >
              {creating ? "Creating…" : "Create market"}
            </button>
            {usdc < 10 && (
              <button type="button" className="btn" disabled={busy} onClick={() => void fund()}>
                Get mUSDC
              </button>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
