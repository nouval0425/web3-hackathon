"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { WalletConnectButton } from "./WalletConnectButton";

type TopBarProps = {
  live: boolean;
  frozen: boolean;
  wallet: string;
  accountCount: number;
  disabled: boolean;
  busy: boolean;
  connect: () => void;
  onOpenModal: (name: "coa" | "telegram") => void;
};

export function TopBar({
  live,
  frozen,
  wallet,
  accountCount,
  disabled,
  busy,
  connect,
  onOpenModal,
}: TopBarProps) {
  const [toolsOpen, setToolsOpen] = useState(false);
  const toolsBtnRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!toolsOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setToolsOpen(false);
        toolsBtnRef.current?.focus();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [toolsOpen]);

  const openAndCloseDrawer = (name: "coa" | "telegram") => {
    setToolsOpen(false);
    onOpenModal(name);
  };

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
        className="relative z-10 mx-auto flex min-h-[64px] w-[min(1260px,calc(100%-32px))] items-center justify-between gap-3 py-2 sm:w-[min(1260px,calc(100%-56px))] lg:w-[min(1260px,calc(100%-80px))]"
      >
        <div className="flex min-w-0 items-center gap-2.5 sm:gap-3">
          <Link
            href="/"
            aria-label="SpendGuard home"
            className="inline-flex min-h-[44px] shrink-0 items-center no-underline"
          >
            <img
              src="/logo-spendguard.png?v=2"
              alt="SpendGuard"
              width={874}
              height={144}
              className="h-6 w-auto object-contain sm:h-7"
            />
          </Link>

          <span className="hidden text-sg-primary/35 sm:inline" aria-hidden="true">
            /
          </span>

          <span
            className="hidden items-center gap-2 rounded-md border border-sg-primary/20 bg-sg-canvas/75 px-2.5 py-1 text-xs font-medium text-sg-primary sm:inline-flex"
            aria-label={live ? "Connected network: Solana Devnet" : "Mode: Local sandbox"}
          >
            <span
              className={`h-2 w-2 rounded-full ${live ? "bg-sg-approved" : "bg-sg-softblock"}`}
              aria-hidden="true"
            />
            {live ? "Solana Devnet" : "Local sandbox"}
          </span>
        </div>

        <div className="hidden items-center gap-1 lg:flex">
          <Link href="/" className="sg-btn-ghost no-underline">
            Overview
          </Link>
          <button
            type="button"
            className="sg-btn-ghost"
            disabled={disabled}
            onClick={() => onOpenModal("coa")}
          >
            <span>Chart of accounts</span>
            <span className="rounded bg-sg-primary/10 px-1.5 py-0.5 font-mono text-[11px] tabular-nums">
              {accountCount}
            </span>
          </button>
          <button
            type="button"
            className="sg-btn-ghost"
            disabled={disabled}
            onClick={() => onOpenModal("telegram")}
          >
            Telegram
          </button>
          <div className="ml-2">
            <WalletConnectButton wallet={wallet} onClick={connect} busy={busy} />
          </div>
        </div>

        <div className="flex items-center gap-2 lg:hidden">
          <WalletConnectButton wallet={wallet} onClick={connect} busy={busy} />
          <button
            ref={toolsBtnRef}
            type="button"
            className="sg-btn-outline px-3"
            aria-expanded={toolsOpen}
            aria-controls="workspace-tools-drawer"
            onClick={() => setToolsOpen((prev) => !prev)}
          >
            {toolsOpen ? "Close" : "Tools"}
          </button>
        </div>
      </nav>

      {toolsOpen && (
        <div
          id="workspace-tools-drawer"
          className="relative z-20 border-t border-sg-primary/15 bg-sg-canvas px-4 py-3 lg:hidden"
        >
          <div className="mx-auto flex w-[min(1260px,100%)] flex-wrap items-center gap-2">
            <span className="inline-flex min-h-[36px] items-center gap-2 rounded-md border border-sg-divider bg-sg-elevated px-2.5 text-xs font-medium text-sg-primary sm:hidden">
              <span
                className={`h-2 w-2 rounded-full ${live ? "bg-sg-approved" : "bg-sg-softblock"}`}
                aria-hidden="true"
              />
              {live ? "Solana Devnet" : "Local sandbox"}
            </span>
            <Link
              href="/"
              className="sg-btn no-underline"
              onClick={() => setToolsOpen(false)}
            >
              Overview
            </Link>
            <button
              type="button"
              className="sg-btn"
              disabled={disabled}
              onClick={() => openAndCloseDrawer("coa")}
            >
              Chart of accounts ({accountCount})
            </button>
            <button
              type="button"
              className="sg-btn"
              disabled={disabled}
              onClick={() => openAndCloseDrawer("telegram")}
            >
              Telegram
            </button>
          </div>
        </div>
      )}
    </header>
  );
}
