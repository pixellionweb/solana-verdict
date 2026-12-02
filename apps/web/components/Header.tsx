"use client";

import Link from "next/link";
import { useBurner } from "@/lib/burner";

const short = (value: string) => `${value.slice(0, 4)}…${value.slice(-4)}`;

export function Header() {
  const { publicKey, sol, usdc, busy, fund } = useBurner();
  const low = sol < 0.005 || usdc < 10;

  return (
    <header className="header">
      <div className="container header-inner">
        <Link className="brand" href="/">
          <span className="brand-mark" />
          Verdict
        </Link>
        <nav className="nav">
          <Link href="/">Markets</Link>
          <Link href="/create">Create</Link>
          <a
            href="https://github.com/pixellionweb/solana-verdict"
            target="_blank"
            rel="noreferrer"
          >
            GitHub
          </a>
        </nav>
        <div className="row">
          {publicKey ? (
            <>
              <span className="chip">
                <span className="dot" />
                {short(publicKey.toBase58())}
              </span>
              <span className="chip">{sol.toFixed(3)} SOL</span>
              <span className="chip">{usdc.toFixed(0)} mUSDC</span>
              {low && (
                <button className="btn" onClick={() => void fund()} disabled={busy}>
                  Fund
                </button>
              )}
            </>
          ) : (
            <span className="chip">Preparing burner…</span>
          )}
        </div>
      </div>
    </header>
  );
}
