"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { useBurner } from "@/lib/burner";
import { explorerAccount } from "@/lib/constants";
import { shortKey } from "@/lib/specsClient";
import { Modal } from "./Modal";

export function Header() {
  const pathname = usePathname();
  const { publicKey, sol, usdc, busy, status, error, fund, refresh } = useBurner();
  const [walletOpen, setWalletOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const low = sol < 0.005 || usdc < 10;

  const copyAddr = async () => {
    if (!publicKey) return;
    await navigator.clipboard.writeText(publicKey.toBase58()).catch(() => null);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  return (
    <>
      <header className="header">
        <div className="container header-inner">
          <Link className="brand" href="/">
            <span className="brand-logo-wrap">
              <img
                src="/images/logo-verdict.webp"
                alt="Verdict logo"
                width={34}
                height={34}
                className="brand-logo"
              />
            </span>
            <span>Verdict</span>
            <span className="brand-tag">Devnet</span>
          </Link>

          <nav className="nav" aria-label="Primary navigation">
            <Link className={`nav-link ${pathname === "/" ? "active" : ""}`} href="/">
              Markets
            </Link>
            <Link className={`nav-link ${pathname === "/create" ? "active" : ""}`} href="/create">
              Create
            </Link>
            <Link className={`nav-link ${pathname === "/verify" ? "active" : ""}`} href="/verify">
              Verify
            </Link>
            <Link
              className={`nav-link ${pathname === "/how-it-works" ? "active" : ""}`}
              href="/how-it-works"
            >
              About
            </Link>
            <a
              className="nav-link"
              href="https://github.com/pixellionweb/solana-verdict"
              target="_blank"
              rel="noreferrer"
            >
              GitHub ↗
            </a>
          </nav>

          <div className="wallet-cluster">
            {publicKey ? (
              <>
                <button
                  type="button"
                  className="wallet-pill"
                  onClick={() => setWalletOpen(true)}
                  title="Inspect burner wallet and faucet"
                >
                  <span className="dot pulse" />
                  <span className="mono">{shortKey(publicKey.toBase58())}</span>
                  <span className="wallet-divider" />
                  <span>{sol.toFixed(3)} SOL</span>
                  <span className="wallet-divider" />
                  <span style={{ color: "var(--mint)", fontWeight: 700 }}>
                    {usdc.toFixed(0)} mUSDC
                  </span>
                </button>
                {low && (
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    onClick={() => void fund()}
                    disabled={busy}
                  >
                    Fund
                  </button>
                )}
              </>
            ) : (
              <span className="chip">
                <span className="dot" />
                Preparing burner…
              </span>
            )}
          </div>
        </div>
      </header>

      <Modal
        open={walletOpen}
        onClose={() => setWalletOpen(false)}
        title="Devnet Burner Wallet"
        subtitle="Zero-friction ephemeral wallet stored in your browser for instant devnet trades."
      >
        {publicKey && (
          <div style={{ display: "grid", gap: 16 }}>
            <div className="card" style={{ padding: 16 }}>
              <div className="between wrap">
                <span className="small muted">Wallet Address</span>
                <a
                  href={explorerAccount(publicKey.toBase58())}
                  target="_blank"
                  rel="noreferrer"
                  className="small"
                  style={{ color: "var(--accent-2)" }}
                >
                  View on Solscan ↗
                </a>
              </div>
              <div
                className="mono small"
                style={{ wordBreak: "break-all", marginTop: 8, color: "#fff" }}
              >
                {publicKey.toBase58()}
              </div>
              <div className="row" style={{ marginTop: 12 }}>
                <button type="button" className="btn btn-sm" onClick={() => void copyAddr()}>
                  {copied ? "Copied ✓" : "Copy address"}
                </button>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => void refresh()}
                  disabled={busy}
                >
                  Refresh balance
                </button>
              </div>
            </div>

            <div className="grid grid-2-eq">
              <div className="card" style={{ padding: 16 }}>
                <div className="small muted">Devnet Gas</div>
                <div style={{ fontSize: 22, fontWeight: 800, marginTop: 4 }}>
                  {sol.toFixed(4)} <span className="small muted">SOL</span>
                </div>
              </div>
              <div className="card" style={{ padding: 16 }}>
                <div className="small muted">Trading Collateral</div>
                <div style={{ fontSize: 22, fontWeight: 800, marginTop: 4, color: "var(--mint)" }}>
                  {usdc.toFixed(2)} <span className="small muted">mUSDC</span>
                </div>
              </div>
            </div>

            {status && <div className="notice info">{status}</div>}
            {error && <div className="notice error">{error}</div>}

            <div className="notice">
              This burner keypair lives only in <code>localStorage</code> and holds test tokens on
              Solana devnet. Click Top-up anytime to request sponsored SOL and mUSDC.
            </div>

            <div className="between wrap">
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => void fund()}
                disabled={busy}
              >
                {busy ? "Funding…" : "Top up SOL & mUSDC"}
              </button>
              <button type="button" className="btn btn-ghost" onClick={() => setWalletOpen(false)}>
                Done
              </button>
            </div>
          </div>
        )}
      </Modal>
    </>
  );
}
