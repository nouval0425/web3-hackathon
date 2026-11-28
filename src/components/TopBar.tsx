"use client";

import { WalletConnectButton } from "./WalletConnectButton";

type TopBarProps = {
  live: boolean;
  wallet: string;
  connect: () => void;
  busy: boolean;
};

export function TopBar({ live, wallet, connect, busy }: TopBarProps) {
  return (
    <header className="border-b border-sg-divider bg-sg-surface">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded focus:bg-sg-primary focus:px-4 focus:py-2 focus:text-sm focus:font-medium focus:text-white"
      >
        Skip to workspace
      </a>
      <nav
        aria-label="Workspace navigation"
        className="mx-auto flex min-h-[72px] w-[min(1240px,calc(100%-24px))] flex-wrap items-center justify-between gap-3 py-2 sm:w-[min(1240px,calc(100%-48px))] lg:w-[min(1240px,calc(100%-80px))]"
      >
        <a
          href="#main"
          className="inline-flex min-h-[44px] items-center gap-2.5 font-serif text-2xl font-normal tracking-[-0.04em] text-sg-primary no-underline sm:text-[28px]"
        >
          <span
            className="sg-brandmark grid h-[32px] w-[28px] place-items-center bg-sg-forest font-serif text-[22px] italic leading-none text-white"
            aria-hidden="true"
          >
            S
          </span>
          <span>SpendGuard</span>
        </a>

        <div className="flex flex-wrap items-center gap-3">
          <span
            className="inline-flex items-center gap-2 rounded border border-sg-divider bg-sg-elevated px-2.5 py-1 text-xs font-medium text-sg-secondary"
            aria-label={live ? "Connected network: Solana Devnet" : "Mode: Local sandbox"}
          >
            <span
              className={`h-2 w-2 rounded-full ${live ? "bg-sg-approved" : "bg-sg-accent"}`}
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
