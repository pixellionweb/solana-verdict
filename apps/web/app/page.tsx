"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { PmAmmClient } from "@pm-amm/sdk";
import { useBurner } from "@/lib/burner";
import { COLLATERAL_MINT, PM_AMM_PROGRAM_ID } from "@/lib/constants";
import { scanSpecs, STATE_LABEL, type OnchainSpec } from "@/lib/verdict";

interface Item {
  spec: OnchainSpec;
  market: any;
  specJson: any | null;
}

const q64 = (value: any): number => Number(BigInt(value?.toString?.() ?? "0") >> 64n);

const stateClass = (state: number): string =>
  ["open", "attested", "disputed", "finalized", "void"][state] ?? "open";

const fmtDate = (ts: number): string =>
  `${new Date(ts * 1000).toLocaleString("en-GB", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "UTC",
  })} UTC`;

const onchainName = (name: number[] | undefined): string =>
  name ? Buffer.from(name).toString("utf8").replace(/\0+$/, "") : "";

export default function Page() {
  const { connection } = useBurner();
  const [items, setItems] = useState<Item[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const read = useMemo(
    () => PmAmmClient.readOnly(connection, PM_AMM_PROGRAM_ID, COLLATERAL_MINT),
    [connection]
  );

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
        // Only markets with a published spec are useful to a visitor; older
        // spike/e2e markets without a spec file are hidden.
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

  const open = items.filter((i) => i.spec.state < 3).length;
  const resolved = items.filter((i) => i.spec.state === 3).length;

  return (
    <>
      <section className="hero">
        <div className="between wrap">
          <div>
            <h1>Markets that settle themselves.</h1>
            <p>
              Trade YES/NO on pm-AMM. When the deadline hits, a keeper publishes the
              metric, the evidence and a signed attestation — and only then can the
              market resolve. The resolution key is a program, not a person.
            </p>
          </div>
          <Link className="btn btn-primary" href="/create">
            Create a market
          </Link>
        </div>
        <div className="hero-stats">
          <div className="stat">
            <b>{items.length}</b>
            <span>markets</span>
          </div>
          <div className="stat">
            <b>{open}</b>
            <span>open</span>
          </div>
          <div className="stat">
            <b>{resolved}</b>
            <span>resolved by code</span>
          </div>
        </div>
      </section>

      {error && <div className="notice error">{error}</div>}

      <section className="grid grid-3" style={{ marginTop: 8 }}>
        {loading &&
          Array.from({ length: 3 }).map((_, i) => (
            <div className="card" key={i}>
              <div className="muted small">Loading…</div>
            </div>
          ))}

        {!loading &&
          items.map(({ spec, market, specJson }) => (
            <Link
              className="card market-card"
              key={spec.market.toBase58()}
              href={`/market/${spec.market.toBase58()}`}
            >
              <div className="between">
                <span className={`badge badge-${stateClass(spec.state)}`}>
                  {STATE_LABEL[spec.state] ?? "Open"}
                </span>
                <span className="small muted">{fmtDate(spec.resolveAt)}</span>
              </div>
              <h3>
                {specJson?.question ??
                  onchainName(market.name) ??
                  `Market ${spec.market.toBase58().slice(0, 6)}`}
              </h3>
              <div className="small muted">
                {spec.state === 3
                  ? `Resolved ${market.winningSide === 1 ? "YES" : "NO"} — verified on-chain`
                  : `YES pool ${q64(market.reserveYes)} · NO pool ${q64(market.reserveNo)}`}
              </div>
            </Link>
          ))}
      </section>

      {!loading && items.length === 0 && (
        <div className="card" style={{ marginTop: 8 }}>
          <h3 style={{ marginTop: 0 }}>No markets yet</h3>
          <p className="muted">
            Create the first Verdict market — pick a template, set a threshold and a
            deadline, and the market becomes tradeable immediately.
          </p>
          <Link className="btn btn-primary" href="/create">
            Create a market
          </Link>
        </div>
      )}
    </>
  );
}
