import type { ReactNode } from "react";

export const metadata = {
  title: "Verdict — verifiable resolution for prediction markets",
  description: "Markets whose outcome is settled by code, not by a key.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body style={{ fontFamily: "ui-sans-serif, system-ui", margin: 0 }}>{children}</body>
    </html>
  );
}
