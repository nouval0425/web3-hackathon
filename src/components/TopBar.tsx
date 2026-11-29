"use client";

import Link from "next/link";
import { WalletConnectButton } from "./WalletConnectButton";

type TopBarProps = {
  live: boolean;
  frozen: boolean;
  wallet: string;
  connect: () => void;
  busy: boolean;
};

export function TopBar({ live, frozen, wallet, connect, busy }: TopBarProps) {
  return (
    <header
      className={`sg-ws-topbar border-b border-sg-primary/15 ${frozen ? "sg-ws-topbar-frozen" : ""}`}
    >
      <div className="sg-hero-grain" aria-hidden="true" />
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-lg focus:bg-sg-primary focus:px-4 focus:py-2 focus:text-sm focus:font-medium focus:text-sg-canvas"
      >
        Skip to workspace
      </a>
      <nav
        aria-label="Workspace navigation"
        className="relative z-10 mx-auto flex min-h-[76px] w-[min(1240px,calc(100%-32px))] flex-wrap items-center justify-between gap-3 py-2.5 sm:w-[min(1240px,calc(100%-56px))] lg:w-[min(1240px,calc(100%-80px))]"
      >
        <Link
          href="/"
          className="inline-flex min-h-[44px] items-center gap-2.5 font-tight text-[23px] font-semibold tracking-[-0.025em] text-sg-primary no-underline sm:text-[25px]"
        >
          <span className="h-[13px] w-[13px] shrink-0 rounded-full bg-sg-primary" aria-hidden="true" />
          <span>SpendGuard</span>
        </Link>

        <div className="flex flex-wrap items-center gap-2.5 sm:gap-4">
          <Link
            href="/"
            className="inline-flex min-h-[44px] items-center rounded-lg px-2.5 text-[15px] font-normal text-sg-primary no-underline transition-opacity hover:opacity-70"
          >
            Overview
          </Link>

          <span
            className="inline-flex min-h-[36px] items-center gap-2 rounded-lg border border-sg-primary/25 bg-sg-canvas/75 px-3 py-1 text-xs font-medium text-sg-primary"
            aria-label={live ? "Connected network: Solana Devnet" : "Mode: Local sandbox"}
          >
            <span
              className={`h-2 w-2 rounded-full ${live ? "bg-sg-approved" : "bg-sg-softblock"}`}
              aria-hidden="true"
            />
            {live ? "Solana Devnet" : "Local sandbox"}
          </span>

          <WalletConnectButton wallet={wallet} onClick={connect} busy={busy} />
        </div>
      </nav>
    </header>
  );
}
