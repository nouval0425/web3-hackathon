import "./globals.css";
import "./landing.css";
import type { Metadata } from "next";
import localFont from "next/font/local";
import type { ReactNode } from "react";

const interTight = localFont({
  src: "./fonts/inter-tight-latin.woff2",
  weight: "400 600",
  style: "normal",
  display: "swap",
  variable: "--font-inter-tight",
});

export const metadata: Metadata = {
  title: "SpendGuard | AI Agent Firewall & Accounting on Solana",
  description:
    "Pre-execution semantic firewall, 2-of-2 dual-signature policy guard, 3-zone CFO escalation, and double-entry general ledger for Solana AI agents.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={interTight.variable}>
      <body className="min-h-screen antialiased">{children}</body>
    </html>
  );
}
