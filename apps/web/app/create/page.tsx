"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import {
  createAssociatedTokenAccountIdempotentInstruction,
  createTransferInstruction,
  getAssociatedTokenAddressSync,
} from "@solana/spl-token";
import { hashSpec, parseSpec } from "@verdict/core";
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

const TEMPLATES: { id: Template; title: string; description: string }[] = [
  {
    id: "funding",
    title: "Funding rate",
    description: "Binance SOL-PERP funding rate at expiry, e.g. ≥ 0.01% per 8h.",
  },
  {
    id: "price",
    title: "SOL price",
    description: "SOL/USD from CoinGecko, e.g. ≥ $150 at expiry.",
  },
  {
    id: "custom",
    title: "Custom JSON",
    description: "Any HTTPS JSON API, a dot path and a threshold.",
  },
];

const DEFAULTS: Record<Template, { question: string; url: string; pick: string; scale: string; threshold: string }> = {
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

  const up = (patch: Partial<typeof form>) => setForm((f) => ({ ...f, ...patch }));
  const selectTemplate = (id: Template) => {
    setTemplate(id);
    setForm({ ...DEFAULTS[id] });
  };

  const estimateHash = useMemo(() => {
    try {
      const chainNow = Math.floor(Date.now() / 1000);
      const resolveAt = chainNow + Number(minutes) * 60;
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
  }, [form, template, op, minutes, disputeSecs]);

  async function create() {
    if (!keypair || !publicKey) return;
    setError(null);
    setCreating(true);
    setStatus("Computing the spec…");
    if (Number(minutes) <= 5) throw new Error("deadline must be more than 5 minutes away");
    if (Number(disputeSecs) < 60 || Number(disputeSecs) > 604800) {
      throw new Error("dispute window must be between 60 and 604800 seconds");
    }
    try {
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

  return (
    <section style={{ paddingTop: 32 }}>
      <Link href="/" className="small muted">
        ← Markets
      </Link>
      <h1 style={{ fontSize: 34, letterSpacing: "-.02em", margin: "14px 0 8px" }}>
        Create a market
      </h1>
      <p className="muted" style={{ marginTop: 0 }}>
        Pick a template, set a threshold and a deadline. The market trades on pm-AMM
        immediately; resolution goes through Verdict&apos;s attestation and dispute window.
      </p>

      <div className="grid grid-3" style={{ marginBottom: 20 }}>
        {TEMPLATES.map((t) => (
          <button
            key={t.id}
            className={`card template ${template === t.id ? "selected" : ""}`}
            onClick={() => selectTemplate(t.id)}
            type="button"
            style={{ textAlign: "left" }}
          >
            <div className="row" style={{ justifyContent: "space-between" }}>
              <b>{t.title}</b>
              {template === t.id && <span className="badge badge-finalized">selected</span>}
            </div>
            <p className="small muted" style={{ marginBottom: 0 }}>
              {t.description}
            </p>
          </button>
        ))}
      </div>

      {error && <div className="notice error" style={{ marginBottom: 16 }}>{error}</div>}
      {status && <div className="notice" style={{ marginBottom: 16 }}>{status}</div>}

      <div className="grid grid-2">
        <div className="card">
          <h3 style={{ marginTop: 0 }}>Question</h3>
          <div className="field">
            <label>What is being resolved?</label>
            <textarea
              className="textarea"
              rows={3}
              value={form.question}
              onChange={(e) => up({ question: e.target.value })}
            />
          </div>

          <h3 style={{ marginTop: 24 }}>Metric</h3>
          <div className="field">
            <label>Source URL (HTTPS JSON)</label>
            <input className="input" value={form.url} onChange={(e) => up({ url: e.target.value })} />
          </div>
          <div className="grid" style={{ gridTemplateColumns: "1fr 1fr", marginTop: 12 }}>
            <div className="field">
              <label>JSON path</label>
              <input className="input" value={form.pick} onChange={(e) => up({ pick: e.target.value })} />
            </div>
            <div className="field">
              <label>Scale (raw → human)</label>
              <input className="input" value={form.scale} onChange={(e) => up({ scale: e.target.value })} />
            </div>
          </div>
          <div className="grid" style={{ gridTemplateColumns: "1fr 1fr", marginTop: 12 }}>
            <div className="field">
              <label>Rule</label>
              <select className="select" value={op} onChange={(e) => setOp(e.target.value as "gte" | "lte" | "eq")}>
                <option value="gte">≥ (at least)</option>
                <option value="lte">≤ (at most)</option>
                <option value="eq">= (equals)</option>
              </select>
            </div>
            <div className="field">
              <label>Threshold (human units)</label>
              <input className="input" value={form.threshold} onChange={(e) => up({ threshold: e.target.value })} />
            </div>
          </div>
        </div>

        <div className="card">
          <h3 style={{ marginTop: 0 }}>Market</h3>
          <div className="grid" style={{ gridTemplateColumns: "1fr 1fr" }}>
            <div className="field">
              <label>Deadline (minutes)</label>
              <input className="input" value={minutes} onChange={(e) => setMinutes(e.target.value)} />
            </div>
            <div className="field">
              <label>Dispute window (seconds)</label>
              <input className="input" value={disputeSecs} onChange={(e) => setDisputeSecs(e.target.value)} />
            </div>
          </div>
          <div className="grid" style={{ gridTemplateColumns: "1fr 1fr", marginTop: 12 }}>
            <div className="field">
              <label>Initial YES price (bps)</label>
              <input
                className="input"
                value={initialPriceBps}
                onChange={(e) => setInitialPriceBps(e.target.value)}
              />
            </div>
            <div className="field">
              <label>Liquidity (mUSDC)</label>
              <input className="input" value={liquidity} onChange={(e) => setLiquidity(e.target.value)} />
            </div>
          </div>
          <div className="field" style={{ marginTop: 12 }}>
            <label>Resolver bond (SOL)</label>
            <input className="input" value={bondSol} onChange={(e) => setBondSol(e.target.value)} />
          </div>

          <div className="small muted" style={{ marginTop: 14, lineHeight: 1.6 }}>
            The market creator is the resolver in this MVP: the same wallet publishes the
            attestation and receives the bond back on a clean finalize.
          </div>

          <div className="notice" style={{ marginTop: 14 }}>
            Spec hash preview:{" "}
            <span className="mono" style={{ wordBreak: "break-all" }}>
              {estimateHash ?? "fill the form"}
            </span>
          </div>

          <div className="row" style={{ marginTop: 18 }}>
            <button
              className="btn btn-primary"
              disabled={creating || busy || !keypair || !estimateHash}
              onClick={() => void create()}
            >
              {creating ? "Creating…" : "Create market"}
            </button>
            {usdc < 10 && (
              <button className="btn" disabled={busy} onClick={() => void fund()}>
                Get mUSDC
              </button>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
