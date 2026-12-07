import type { ReactNode } from "react";
import Link from "next/link";
import { JetBrains_Mono, Plus_Jakarta_Sans } from "next/font/google";
import "./globals.css";
import { BurnerProvider } from "@/lib/burner";
import { Header } from "@/components/Header";

const sans = Plus_Jakarta_Sans({
  subsets: ["latin"],
  variable: "--font-sans",
  weight: ["400", "500", "600", "700", "800"],
});

const mono = JetBrains_Mono({
  subsets: ["latin"],
  variable: "--font-mono",
  weight: ["400", "500", "600", "700"],
});

export const metadata = {
  title: "Verdict — Verifiable Resolution for pm-AMM on Solana",
  description:
    "Prediction markets settled by cryptographic specs, signed attestations, and PDA-gated CPI on Solana.",
  icons: {
    icon: "/images/logo-verdict.webp",
  },
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={`${sans.variable} ${mono.variable}`}>
      <body>
        <div className="page-backdrop" aria-hidden="true" />
        <BurnerProvider>
          <Header />
          <main className="container">{children}</main>
          <footer className="footer">
            <div className="container between wrap" style={{ gap: 20 }}>
              <div className="row" style={{ gap: 12 }}>
                <img
                  src="/images/logo-verdict.webp"
                  alt="Verdict"
                  width={26}
                  height={26}
                  style={{ borderRadius: 6 }}
                />
                <div>
                  <div style={{ fontWeight: 700, color: "var(--fg)" }}>
                    Verdict Protocol · Solana Devnet
                  </div>
                  <div className="xs muted">
                    pm-AMM <span className="mono">GV1F…N16y</span> · Verdict{" "}
                    <span className="mono">9c8w…zszJ</span>
                  </div>
                </div>
              </div>
              <div className="row wrap" style={{ gap: 16 }}>
                <Link href="/" className="small muted">
                  Markets
                </Link>
                <Link href="/create" className="small muted">
                  Create
                </Link>
                <Link href="/verify" className="small muted">
                  Verify Proofs
                </Link>
                <Link href="/how-it-works" className="small muted">
                  About
                </Link>
                <a
                  href="https://solscan.io/account/9c8wiNWDMW6QQeq5W2JBroWwy2TtpnVdCo8iJ8ZQzszJ?cluster=devnet"
                  target="_blank"
                  rel="noreferrer"
                  className="small"
                  style={{ color: "var(--accent-2)" }}
                >
                  Verdict program ↗
                </a>
              </div>
            </div>
          </footer>
        </BurnerProvider>
      </body>
    </html>
  );
}
