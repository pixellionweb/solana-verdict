import type { ReactNode } from "react";
import "./globals.css";
import { BurnerProvider } from "@/lib/burner";
import { Header } from "@/components/Header";

export const metadata = {
  title: "Verdict — verifiable resolution for prediction markets",
  description: "Markets whose outcome is settled by code, not by a key.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>
        <BurnerProvider>
          <Header />
          <main className="container">{children}</main>
          <footer className="footer">
            <div className="container between wrap">
              <span>Verdict · devnet · pm-AMM program GV1F…N16y</span>
              <a href="https://solscan.io/account/9c8wiNWDMW6QQeq5W2JBroWwy2TtpnVdCo8iJ8ZQzszJ?cluster=devnet" target="_blank" rel="noreferrer">
                Verdict program ↗
              </a>
            </div>
          </footer>
        </BurnerProvider>
      </body>
    </html>
  );
}
