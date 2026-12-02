"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { PublicKey } from "@solana/web3.js";
import {
  applyRule,
  hashEvidence,
  readingFromValue,
  signAttestation,
  valueFromEvidence,
} from "@verdict/core";
import { PmAmmClient } from "@pm-amm/sdk";
import { useBurner } from "@/lib/burner";
import { COLLATERAL_MINT, PM_AMM_PROGRAM_ID, explorerAccount, explorerTx } from "@/lib/constants";
import {
  decodeSpec,
  disputeIx,
  fetchAttestation,
  finalizeIx,
  postAttestationIx,
  specPda,
  STATE_LABEL,
  type OnchainAttestation,
  type OnchainSpec,
} from "@/lib/verdict";

const stateClass = (state: number): string =>
  ["open", "attested", "disputed", "finalized", "void"][state] ?? "open";

const fmtDate = (ts: number): string =>
  `${new Date(ts * 1000).toLocaleString("en-GB", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "UTC",
  })} UTC`;

const q64 = (value: any): number => Number(BigInt(value?.toString?.() ?? "0") >> 64n);
const errMsg = (e: unknown): string => (e instanceof Error ? e.message : String(e));

const onchainName = (name: number[] | undefined): string =>
  name ? Buffer.from(name).toString("utf8").replace(/\0+$/, "") : "";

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
  const [now, setNow] = useState(Math.floor(Date.now() / 1000));
  const [actionBusy, setActionBusy] = useState(false);

  const load = useCallback(async () => {
    let info;
    try {
      info = await connection.getAccountInfo(specPda(marketKey));
    } catch (e) {
      // Public devnet RPC occasionally rate-limits; the 15s interval retries.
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
    setError(null);
    setLoading(false);
  }, [connection, marketKey, read]);

  useEffect(() => {
    void load();
    const id = setInterval(() => void load(), 15_000);
    return () => clearInterval(id);
  }, [load]);

  useEffect(() => {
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

  async function run(action: () => Promise<string | void>, label: string) {
    setError(null);
    setActionBusy(true);
    try {
      const sig = await action();
      if (typeof sig === "string") setTxSig(sig);
      await load();
    } catch (e) {
      setError(`${label}: ${errMsg(e)}`);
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

  const claim = () =>
    run(async () => {
      if (!client) throw new Error("burner is not ready");
      return client.send.claimWinnings(marketKey);
    }, "claim");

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

  if (loading) {
    return <div className="card" style={{ marginTop: 32 }}>Loading market…</div>;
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
    specJson?.question ?? onchainName(market.name) ?? `Market ${address.slice(0, 6)}`;

  return (
    <>
      <section className="hero" style={{ paddingBottom: 12 }}>
        <Link href="/" className="small muted">
          ← Markets
        </Link>
        <div className="between wrap" style={{ marginTop: 12 }}>
          <h1 style={{ margin: 0, fontSize: 30 }}>{question}</h1>
          <span className={`badge badge-${stateClass(spec.state)}`}>
            {STATE_LABEL[spec.state] ?? "Open"}
          </span>
        </div>
        <p className="muted small" style={{ marginTop: 10 }}>
          {spec.state === 3
            ? `Resolved ${market.winningSide === 1 ? "YES" : "NO"} · ` 
            : tradingOpen
              ? `Trading closes ${fmtDate(endTs)} · `
              : `Trading closed · `}
          <a href={explorerAccount(address)} target="_blank" rel="noreferrer">
            market {address.slice(0, 4)}…{address.slice(-4)} ↗
          </a>
        </p>
      </section>

      {error && <div className="notice error" style={{ marginBottom: 16 }}>{error}</div>}
      {txSig && (
        <div className="notice" style={{ marginBottom: 16 }}>
          Transaction confirmed:{" "}
          <a href={explorerTx(txSig)} target="_blank" rel="noreferrer">
            {txSig.slice(0, 12)}… ↗
          </a>
        </div>
      )}

      <div className="grid grid-2">
        <div className="grid" style={{ alignContent: "start" }}>
          <div className="card">
            <div className="between">
              <h3 style={{ margin: 0 }}>Trade</h3>
              <span className="small muted">
                YES pool {q64(market.reserveYes)} · NO pool {q64(market.reserveNo)}
              </span>
            </div>

            {tradingOpen ? (
              <>
                <div className="row wrap" style={{ marginTop: 16 }}>
                  <input
                    className="input"
                    style={{ maxWidth: 160 }}
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                    inputMode="decimal"
                  />
                  <span className="muted small">mUSDC</span>
                  <span className="small muted">balance {usdc.toFixed(2)}</span>
                </div>
                <div className="row" style={{ marginTop: 14 }}>
                  <button
                    className="btn btn-yes"
                    disabled={actionBusy || busy || !client}
                    onClick={() => void trade("yes")}
                  >
                    Buy YES
                  </button>
                  <button
                    className="btn btn-no"
                    disabled={actionBusy || busy || !client}
                    onClick={() => void trade("no")}
                  >
                    Buy NO
                  </button>
                </div>
                <p className="small muted" style={{ marginBottom: 0 }}>
                  2% fee on the USDC leg, split between the pm-AMM DAO and the market
                  creator. YES/NO token accounts are created automatically.
                </p>
                {usdc < 10 && (
                  <button className="btn" onClick={() => void fund()} disabled={busy}>
                    Get mUSDC from the faucet
                  </button>
                )}
              </>
            ) : spec.state === 3 ? (
              <>
                <p className="muted" style={{ marginTop: 12 }}>
                  The market is resolved. Winning tokens redeem for 1 mUSDC each.
                </p>
                <button
                  className="btn btn-primary"
                  disabled={actionBusy || busy || !client}
                  onClick={() => void claim()}
                >
                  Claim winnings
                </button>
              </>
            ) : (
              <p className="muted" style={{ marginTop: 12 }}>
                Trading is closed. The market waits for an attestation and the dispute
                window.
              </p>
            )}
          </div>

          <div className="card">
            <h3 style={{ marginTop: 0 }}>Resolution</h3>
            {spec.state === 0 && (
              <p className="muted small">
                {now >= spec.resolveAt
                  ? isResolver
                    ? "Deadline passed. Publish the attestation to start the dispute window."
                    : `Deadline passed. Resolver ${spec.resolver.toBase58().slice(0, 4)}… will attest; the keeper does this automatically.`
                  : `Attestation opens in ${Math.max(0, spec.resolveAt - now)}s (${fmtDate(spec.resolveAt)}).`}
              </p>
            )}

            {attestation && (
              <div className="small" style={{ lineHeight: 1.7 }}>
                <div>
                  Outcome: <b>{attestation.outcome === 1 ? "YES" : "NO"}</b> · reading{" "}
                  <b>{attestation.reading / 1_000_000}</b>
                </div>
                <div className="muted">
                  posted {fmtDate(attestation.postedAt)} · signer{" "}
                  {attestation.signer.toBase58().slice(0, 4)}…
                </div>
                <div className="muted">
                  evidence{" "}
                  <a
                    href={`/api/evidence?hash=${attestation.evidenceHash}`}
                    target="_blank"
                    rel="noreferrer"
                    className="mono"
                  >
                    {attestation.evidenceHash.slice(0, 10)}… ↗
                  </a>
                </div>
                <div className="muted">
                  {windowOpen
                    ? `dispute window closes in ${Math.max(
                        0,
                        attestation.postedAt + spec.disputeSecs - now
                      )}s`
                    : "dispute window closed"}
                </div>
              </div>
            )}

            <div className="row wrap" style={{ marginTop: 16 }}>
              {canAttest && (
                <button
                  className="btn btn-primary"
                  disabled={actionBusy || busy}
                  onClick={() => void attestNow()}
                >
                  Publish attestation
                </button>
              )}
              {canFinalize && (
                <button
                  className="btn btn-primary"
                  disabled={actionBusy || busy}
                  onClick={() => void finalize()}
                >
                  Finalize resolution
                </button>
              )}
              {canDispute && (
                <button className="btn btn-no" disabled={actionBusy || busy} onClick={() => void dispute()}>
                  Dispute (bond 2×)
                </button>
              )}
              {spec.state === 2 && (
                <span className="badge badge-disputed">Disputed — arbitration pending</span>
              )}
            </div>
          </div>
        </div>

        <div className="grid" style={{ alignContent: "start" }}>
          <div className="card">
            <h3 style={{ marginTop: 0 }}>Spec</h3>
            <div className="small" style={{ lineHeight: 1.8 }}>
              <div className="muted">question</div>
              <div>{specJson?.question ?? "—"}</div>
              <div className="muted" style={{ marginTop: 8 }}>source</div>
              <div>
                {specJson?.source?.kind ?? "—"} ·{" "}
                {specJson?.source?.url
                  ? new URL(specJson.source.url).hostname
                  : "unknown host"}
              </div>
              <div className="muted" style={{ marginTop: 8 }}>rule</div>
              <div>
                {specJson?.rule?.op ?? "—"} {specJson?.rule?.threshold ?? "—"} · reading in
                micro-units
              </div>
              <div className="muted" style={{ marginTop: 8 }}>resolve at</div>
              <div>{fmtDate(spec.resolveAt)}</div>
              <div className="muted" style={{ marginTop: 8 }}>dispute window</div>
              <div>{spec.disputeSecs}s · bond {spec.bond.toString()} lamports</div>
              <div className="muted" style={{ marginTop: 8 }}>spec hash</div>
              <div className="mono" style={{ wordBreak: "break-all" }}>
                {spec.specHash}
              </div>
            </div>
          </div>

          <div className="card">
            <h3 style={{ marginTop: 0 }}>Wallet</h3>
            <p className="small muted">
              Burner {publicKey?.toBase58().slice(0, 4)}… · {sol.toFixed(3)} SOL ·{" "}
              {usdc.toFixed(2)} mUSDC
            </p>
            <p className="small muted" style={{ marginBottom: 0 }}>
              The burner is created locally and funded with devnet SOL + mUSDC. No
              extension, no signup. It only holds test tokens.
            </p>
          </div>
        </div>
      </div>
    </>
  );
}
