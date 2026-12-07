"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import { verifyResolution, type Spec, type VerifyReport } from "@verdict/core";
import { useBurner } from "@/lib/burner";
import { explorerAccount } from "@/lib/constants";
import { fmtDateUtc, shortKey, stateClass } from "@/lib/specsClient";
import {
  fetchAttestation,
  scanSpecs,
  STATE_LABEL,
  type OnchainAttestation,
  type OnchainSpec,
} from "@/lib/verdict";

interface VerifiableMarket {
  spec: OnchainSpec;
  specJson: Spec;
  specFilename: string | null;
  attestation: OnchainAttestation;
}

const CHECK_DESCRIPTIONS: Record<
  keyof Pick<VerifyReport, "specHash" | "evidenceHash" | "reading" | "outcome" | "signature">,
  { title: string; detail: string }
> = {
  specHash: {
    title: "1. Canonical Spec Hash (RFC 8785 JCS)",
    detail: "sha256(JCS(spec)) matches on-chain Spec PDA & signed payload.",
  },
  evidenceHash: {
    title: "2. Raw Upstream Evidence Hash",
    detail: "sha256(raw_api_bytes) matches committed evidenceHash.",
  },
  reading: {
    title: "3. Deterministic Reading Extraction",
    detail: "Re-parses raw upstream JSON path & scale into micro-units.",
  },
  outcome: {
    title: "4. Threshold Rule Evaluation",
    detail: "Re-applies op & threshold to recomputed reading.",
  },
  signature: {
    title: "5. Ed25519 Resolver Signature",
    detail: "Verifies resolver cryptographic signature over canonical payload.",
  },
};

function VerifyContent() {
  const searchParams = useSearchParams();
  const initialMarket = searchParams.get("market");
  const { connection } = useBurner();

  const [markets, setMarkets] = useState<VerifiableMarket[]>([]);
  const [selectedAddress, setSelectedAddress] = useState<string>("");
  const [loadingList, setLoadingList] = useState(true);

  const [rawBytes, setRawBytes] = useState<Uint8Array | null>(null);
  const [attFile, setAttFile] = useState<any | null>(null);
  const [tamper, setTamper] = useState(false);
  const [report, setReport] = useState<VerifyReport | null>(null);
  const [verifyError, setVerifyError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<"spec" | "evidence" | "attestation">("evidence");
  const [copiedCli, setCopiedCli] = useState(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const specs = await scanSpecs(connection);
        let index: Record<string, string> = {};
        try {
          const res = await fetch("/specs/index.json");
          if (res.ok) index = (await res.json()) as Record<string, string>;
        } catch {
          // ignore
        }

        const list: VerifiableMarket[] = [];
        for (const spec of specs) {
          let specJson: Spec | null = null;
          let specFilename: string | null = null;
          try {
            const local = localStorage.getItem(`verdict:spec:${spec.specHash}`);
            if (local) specJson = JSON.parse(local) as Spec;
          } catch {
            // ignore
          }
          if (!specJson && index[spec.specHash]) {
            specFilename = index[spec.specHash];
            try {
              const res = await fetch(`/specs/${specFilename}`);
              if (res.ok) specJson = (await res.json()) as Spec;
            } catch {
              // ignore
            }
          }
          if (!specJson) continue;
          const attestation = await fetchAttestation(connection, spec.market);
          if (!attestation) continue;
          list.push({ spec, specJson, specFilename, attestation });
        }

        list.sort((a, b) => b.attestation.postedAt - a.attestation.postedAt);
        if (!cancelled) {
          setMarkets(list);
          if (list.length > 0) {
            const match =
              initialMarket && list.find((m) => m.spec.market.toBase58() === initialMarket);
            setSelectedAddress(match ? match.spec.market.toBase58() : list[0].spec.market.toBase58());
          }
        }
      } finally {
        if (!cancelled) setLoadingList(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [connection, initialMarket]);

  const current = useMemo(
    () => markets.find((m) => m.spec.market.toBase58() === selectedAddress) ?? null,
    [markets, selectedAddress]
  );

  const loadProofArtifacts = useCallback(async (item: VerifiableMarket) => {
    setVerifyError(null);
    setReport(null);
    setRawBytes(null);
    setAttFile(null);
    setTamper(false);

    const hash = item.attestation.evidenceHash;
    try {
      let bytes: Uint8Array | null = null;
      const localEv = localStorage.getItem(`verdict:evidence:${hash}`);
      if (localEv) {
        bytes = Uint8Array.from(Buffer.from(localEv, "base64"));
      } else {
        const res = await fetch(`/api/evidence?hash=${hash}`);
        if (res.ok) {
          bytes = new Uint8Array(await res.arrayBuffer());
        }
      }

      const attRes = await fetch(`/api/evidence?hash=${hash}&kind=attestation`);
      const att = attRes.ok ? await attRes.json() : null;

      if (!bytes || !att) {
        setVerifyError(
          "Raw evidence or attestation file for this market is not cached on the web server yet. Run the keeper or check committed proofs in evidence/."
        );
        return;
      }
      setRawBytes(bytes);
      setAttFile(att);
    } catch (err) {
      setVerifyError(err instanceof Error ? err.message : String(err));
    }
  }, []);

  useEffect(() => {
    if (current) {
      void loadProofArtifacts(current);
    }
  }, [current, loadProofArtifacts]);

  useEffect(() => {
    if (!current || !rawBytes || !attFile) return;
    let cancelled = false;
    (async () => {
      let evidenceToCheck = rawBytes;
      if (tamper && rawBytes.length > 2) {
        const cloned = new Uint8Array(rawBytes);
        cloned[cloned.length - 2] = cloned[cloned.length - 2] === 49 ? 50 : 49;
        evidenceToCheck = cloned;
      }
      const res = await verifyResolution({
        spec: current.specJson,
        expectedSpecHash: current.spec.specHash,
        evidence: evidenceToCheck,
        attestation: attFile.payload,
        signature: attFile.signature,
        resolverPublicKey: attFile.resolverPublicKey,
      });
      if (!cancelled) setReport(res);
    })();
    return () => {
      cancelled = true;
    };
  }, [current, rawBytes, attFile, tamper]);

  const cliCommand = current
    ? `pnpm verify \\\n  specs/${current.specFilename ?? "<spec>.json"} \\\n  evidence/${current.attestation.evidenceHash}.json \\\n  evidence/${current.attestation.evidenceHash}.attestation.json`
    : "";

  const copyCli = async () => {
    if (!cliCommand) return;
    await navigator.clipboard.writeText(cliCommand).catch(() => null);
    setCopiedCli(true);
    setTimeout(() => setCopiedCli(false), 1800);
  };

  const evidenceDisplay = useMemo(() => {
    if (!rawBytes) return "";
    const txt = new TextDecoder().decode(rawBytes);
    try {
      return JSON.stringify(JSON.parse(txt), null, 2);
    } catch {
      return txt;
    }
  }, [rawBytes]);

  return (
    <section style={{ paddingTop: 32 }}>
      <Link href="/" className="small muted">
        ← All Markets
      </Link>

      {/* High-contrast hero showcase */}
      <div className="spotlight-card" style={{ marginTop: 14, marginBottom: 24 }}>
        <div className="grid grid-2" style={{ alignItems: "center", gap: 26 }}>
          <div>
            <span className="eyebrow-pill" style={{ marginBottom: 12 }}>
              Zero-Trust Audit Tool
            </span>
            <h1 style={{ margin: "4px 0 10px", fontSize: "clamp(28px, 3.6vw, 40px)" }}>
              Recompute any <span className="text-gradient">Verdict resolution</span>
            </h1>
            <p className="muted small" style={{ lineHeight: 1.65, margin: 0 }}>
              Every attested or finalized market publishes its deterministic spec, raw API bytes,
              and Ed25519 signature. Select a live devnet market below to run all five independent
              cryptographic checks directly in your browser.
            </p>
          </div>
          <div
            style={{
              borderRadius: 16,
              overflow: "hidden",
              border: "1px solid rgba(34, 211, 238, 0.35)",
              maxHeight: 220,
            }}
          >
            <img
              src="/images/promo-verify.jpg"
              alt="Cryptographic verification shield"
              width={1024}
              height={576}
              style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }}
            />
          </div>
        </div>
      </div>

      {loadingList ? (
        <div className="card">Scanning devnet attested &amp; finalized markets…</div>
      ) : markets.length === 0 ? (
        <div className="card">
          <h3 style={{ marginTop: 0 }}>No attested markets found yet</h3>
          <p className="muted small">Create or wait for a market to pass its resolve timestamp.</p>
        </div>
      ) : (
        <div className="grid grid-2">
          {/* Left Column: Selector + 5 Checks */}
          <div className="grid" style={{ alignContent: "start" }}>
            <div className="card">
              <div className="between wrap" style={{ marginBottom: 12 }}>
                <h3 style={{ margin: 0 }}>Select Attested Market</h3>
                {current && (
                  <span className={`badge badge-${stateClass(current.spec.state)}`}>
                    {STATE_LABEL[current.spec.state] ?? "Attested"}
                  </span>
                )}
              </div>
              <select
                className="select"
                value={selectedAddress}
                onChange={(e) => setSelectedAddress(e.target.value)}
                aria-label="Select attested market"
              >
                {markets.map((m) => (
                  <option key={m.spec.market.toBase58()} value={m.spec.market.toBase58()}>
                    [{STATE_LABEL[m.spec.state]}] {m.specJson.question} (
                    {shortKey(m.spec.market.toBase58())})
                  </option>
                ))}
              </select>

              {current && (
                <div className="between wrap xs muted" style={{ marginTop: 12 }}>
                  <span>Posted {fmtDateUtc(current.attestation.postedAt)}</span>
                  <div className="row" style={{ gap: 12 }}>
                    <Link
                      href={`/market/${current.spec.market.toBase58()}`}
                      style={{ color: "var(--accent-2)" }}
                    >
                      Open market →
                    </Link>
                    <a
                      href={explorerAccount(current.spec.market.toBase58())}
                      target="_blank"
                      rel="noreferrer"
                    >
                      Solscan ↗
                    </a>
                  </div>
                </div>
              )}
            </div>

            {verifyError && <div className="notice error">{verifyError}</div>}

            {report && (
              <div className="card">
                <div className="between wrap" style={{ marginBottom: 16 }}>
                  <div className="row" style={{ gap: 10 }}>
                    <img src="/images/icon-shield.webp" alt="" width={30} height={30} />
                    <div>
                      <h3 style={{ margin: 0 }}>Five Independent Checks</h3>
                      <div className="xs muted">
                        {report.ok
                          ? "All 5 cryptographic invariants verified"
                          : "Tamper detected — verification rejected"}
                      </div>
                    </div>
                  </div>
                  <span
                    className={`badge ${report.ok ? "badge-finalized" : "badge-disputed"}`}
                    style={{ fontSize: 13, padding: "6px 14px" }}
                  >
                    {report.ok ? "VERIFIED OK" : "FAILED"}
                  </span>
                </div>

                <div style={{ display: "grid", gap: 10 }}>
                  {(
                    ["specHash", "evidenceHash", "reading", "outcome", "signature"] as const
                  ).map((key) => {
                    const status = report[key];
                    const meta = CHECK_DESCRIPTIONS[key];
                    return (
                      <div key={key} className={`verify-check ${status}`}>
                        <div>
                          <div style={{ fontWeight: 700, fontSize: 13.5 }}>{meta.title}</div>
                          <div className="xs muted" style={{ marginTop: 2 }}>
                            {meta.detail}
                          </div>
                        </div>
                        <span
                          className={`badge ${
                            status === "ok" ? "badge-finalized" : "badge-disputed"
                          }`}
                        >
                          {status === "ok" ? "PASS" : "MISMATCH"}
                        </span>
                      </div>
                    );
                  })}
                </div>

                <div
                  className="between wrap"
                  style={{
                    marginTop: 18,
                    paddingTop: 16,
                    borderTop: "1px solid var(--border)",
                  }}
                >
                  <div className="small">
                    Recomputed outcome:{" "}
                    <b style={{ color: report.recomputed?.outcome === 1 ? "var(--mint)" : "#fda4af" }}>
                      {report.recomputed ? (report.recomputed.outcome === 1 ? "YES" : "NO") : "ERR"}
                    </b>{" "}
                    {report.recomputed && (
                      <span className="muted mono xs">
                        (reading {report.recomputed.reading / 1_000_000})
                      </span>
                    )}
                  </div>
                  <button
                    type="button"
                    className={`btn btn-sm ${tamper ? "btn-yes" : "btn-no"}`}
                    onClick={() => setTamper((t) => !t)}
                  >
                    {tamper ? "Restore Genuine Bytes" : "Simulate 1-Byte Tamper"}
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Right Column: CLI & JSON Inspector */}
          <div className="grid" style={{ alignContent: "start" }}>
            <div className="card">
              <div className="between" style={{ marginBottom: 10 }}>
                <h3 style={{ margin: 0 }}>CLI Re-Verification</h3>
                <button
                  type="button"
                  className="btn btn-outline-gradient btn-sm"
                  onClick={() => void copyCli()}
                >
                  {copiedCli ? "Copied ✓" : "Copy command"}
                </button>
              </div>
              <p className="xs muted" style={{ marginTop: 0 }}>
                Run the exact same deterministic verifier locally from the repository root:
              </p>
              <pre className="code-box mono" style={{ margin: 0 }}>
                {cliCommand}
              </pre>
            </div>

            {current && (
              <div className="card">
                <div className="between wrap" style={{ marginBottom: 12 }}>
                  <h3 style={{ margin: 0 }}>Public Proof Payloads</h3>
                  <div className="filter-tabs">
                    {(
                      [
                        ["evidence", "Raw Evidence"],
                        ["spec", "Spec JSON"],
                        ["attestation", "Attestation"],
                      ] as const
                    ).map(([k, lbl]) => (
                      <button
                        key={k}
                        type="button"
                        className={`filter-tab ${activeTab === k ? "active" : ""}`}
                        style={{ padding: "5px 10px", fontSize: 12 }}
                        onClick={() => setActiveTab(k)}
                      >
                        {lbl}
                      </button>
                    ))}
                  </div>
                </div>

                <pre
                  className="code-box mono proof-payload"
                  style={{ maxHeight: 330, margin: 0 }}
                >
                  {activeTab === "spec"
                    ? JSON.stringify(current.specJson, null, 2)
                    : activeTab === "evidence"
                      ? evidenceDisplay || "Not loaded"
                      : attFile
                        ? JSON.stringify(attFile, null, 2)
                        : "Not loaded"}
                </pre>
              </div>
            )}
          </div>
        </div>
      )}
    </section>
  );
}

export default function VerifyPage() {
  return (
    <Suspense fallback={<div className="card" style={{ marginTop: 32 }}>Loading verifier…</div>}>
      <VerifyContent />
    </Suspense>
  );
}
