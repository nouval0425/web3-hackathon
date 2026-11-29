"use client";

import { useState } from "react";
import { amountText, type Snapshot, type Voucher } from "@/lib/workspace";

type FirewallFeedProps = {
  s: Snapshot;
  now: number;
  loading: boolean;
  error: string;
  retry: () => void;
};

function statusStyles(status: Voucher["status"], expired: boolean) {
  if (expired || status === "EXPIRED") {
    return {
      label: "EXPIRED",
      classes: "border-sg-control/40 bg-sg-elevated text-sg-secondary",
    };
  }
  switch (status) {
    case "APPROVED":
      return {
        label: "APPROVED",
        classes: "border-sg-approved/40 bg-sg-approved-bg text-sg-approved",
      };
    case "SOFT_BLOCK":
      return {
        label: "SOFT BLOCK",
        classes: "border-sg-softblock/40 bg-sg-softblock-bg text-sg-softblock",
      };
    case "HARD_BLOCK":
      return {
        label: "HARD BLOCK",
        classes: "border-sg-hardblock/40 bg-sg-hardblock-bg text-sg-hardblock",
      };
    case "REJECTED":
      return {
        label: "REJECTED",
        classes: "border-sg-control/40 bg-sg-elevated text-sg-primary",
      };
    default:
      return {
        label: "CONFIRMING",
        classes: "border-sg-control/40 bg-sg-elevated text-sg-primary",
      };
  }
}

export function FirewallFeed({ s, now, loading, error, retry }: FirewallFeedProps) {
  const [tab, setTab] = useState<"queue" | "log">("queue");
  const [copiedId, setCopiedId] = useState("");

  const pending = s.txs.filter(
    (voucher) => voucher.status === "SOFT_BLOCK" && voucher.expires_at !== null && Date.parse(voucher.expires_at) > now,
  );
  const rows = tab === "queue" ? pending : s.txs;

  function copyHash(txId: string, hash: string) {
    if (typeof navigator !== "undefined" && navigator.clipboard) {
      void navigator.clipboard.writeText(hash).then(() => {
        setCopiedId(txId);
        setTimeout(() => setCopiedId((current) => (current === txId ? "" : current)), 1800);
      });
    }
  }

  return (
    <section
      aria-labelledby="firewall-feed-heading"
      className="flex h-full min-w-0 flex-col overflow-hidden rounded-2xl border border-sg-control/60 bg-sg-surface"
    >
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-sg-divider bg-sg-elevated px-5 py-4 sm:px-6 sm:py-5">
        <div>
          <h2
            id="firewall-feed-heading"
            className="font-tight text-2xl font-medium leading-tight tracking-[-0.025em] text-sg-primary sm:text-[28px]"
          >
            Firewall feed
          </h2>
          <p className="mt-0.5 text-xs text-sg-secondary">
            Live LiteSVM pre-execution queue and CFO approval vouchers
          </p>
        </div>
        <span className="rounded-md border border-sg-divider bg-sg-surface px-2.5 py-1 font-mono text-xs font-medium tabular-nums text-sg-primary">
          {s.txs.length} {s.txs.length === 1 ? "request" : "requests"}
        </span>
      </header>

      <div
        role="group"
        aria-label="Firewall feed view"
        className="flex flex-wrap items-center gap-2 border-b border-sg-divider bg-sg-canvas px-5 py-2.5 sm:px-6"
      >
        <button
          type="button"
          aria-pressed={tab === "queue"}
          onClick={() => setTab("queue")}
          className={`inline-flex min-h-[44px] items-center gap-2 rounded-lg border-[1.4px] px-3.5 py-2 text-[13px] font-medium transition-colors duration-100 ${
            tab === "queue"
              ? "border-sg-primary bg-sg-primary text-sg-canvas"
              : "border-sg-control bg-sg-surface text-sg-primary hover:bg-sg-elevated"
          }`}
        >
          <span>Approval queue</span>
          <span
            className={`rounded px-1.5 py-0.5 font-mono text-xs tabular-nums ${
              tab === "queue" ? "bg-sg-canvas/20 text-sg-canvas" : "bg-sg-elevated text-sg-primary"
            }`}
          >
            {pending.length}
          </span>
        </button>

        <button
          type="button"
          aria-pressed={tab === "log"}
          onClick={() => setTab("log")}
          className={`inline-flex min-h-[44px] items-center rounded-lg border-[1.4px] px-3.5 py-2 text-[13px] font-medium transition-colors duration-100 ${
            tab === "log"
              ? "border-sg-primary bg-sg-primary text-sg-canvas"
              : "border-sg-control bg-sg-surface text-sg-primary hover:bg-sg-elevated"
          }`}
        >
          Inspection log
        </button>
      </div>

      {loading ? (
        <div className="flex flex-1 flex-col items-center justify-center px-6 py-12 text-center">
          <p className="text-sm font-medium text-sg-primary">Loading firewall evaluations and pending vouchers...</p>
          <p className="mt-1 text-xs text-sg-secondary">Syncing agent policy and pre-approval queue.</p>
        </div>
      ) : error ? (
        <div role="alert" className="m-5 rounded-xl border border-sg-hardblock bg-sg-hardblock-bg p-4 text-sm text-sg-hardblock">
          <p className="font-semibold">Unable to load firewall feed</p>
          <p className="mt-1">{error}</p>
          <button type="button" onClick={retry} className="sg-btn mt-3">
            Reload queue
          </button>
        </div>
      ) : rows.length === 0 ? (
        <div className="flex flex-1 flex-col items-center justify-center px-6 py-14 text-center">
          <div
            className="sg-ledger-icon mb-4 flex h-[44px] w-[36px] flex-col justify-center gap-1 rounded-[4px] border border-sg-control bg-sg-elevated px-1.5"
            aria-hidden="true"
          >
            <span className="block h-[1.5px] bg-sg-control" />
            <span className="block h-[1.5px] bg-sg-control" />
            <span className="block h-[1.5px] bg-sg-control" />
          </div>
          <h3 className="font-tight text-xl font-medium tracking-[-0.02em] text-sg-primary">
            {tab === "queue" ? "No vouchers to review" : "No inspections yet"}
          </h3>
          <p className="mt-1.5 max-w-[38ch] text-sm text-sg-secondary">
            {tab === "queue"
              ? "Soft-blocked AI agent transfers appear here in the 2010 clearing queue and are routed to Telegram for CFO approval."
              : "Send a payment instruction to the AI agent console to view live pre-execution firewall evaluations."}
          </p>
        </div>
      ) : (
        <ul className="max-h-[500px] divide-y divide-sg-divider overflow-y-auto p-0 m-0 list-none">
          {rows.map((voucher) => {
            const remaining = voucher.expires_at
              ? Math.min(600, Math.max(0, Math.ceil((Date.parse(voucher.expires_at) - now) / 1000)))
              : 0;
            const elapsed = voucher.status === "SOFT_BLOCK" && remaining === 0;
            const badge = statusStyles(voucher.status, elapsed);
            const reasonText = (voucher.block_reason_code ?? voucher.status)
              .replaceAll("_", " ")
              .toLowerCase();

            return (
              <li
                key={voucher.tx_id}
                className={`space-y-3 px-5 py-4 sm:px-6 ${tab === "queue" ? "bg-sg-elevated/45" : ""}`}
              >
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <strong className="text-[15px] font-medium text-sg-primary">{voucher.vendor_name}</strong>
                    <span className={`inline-flex rounded-md border px-2 py-0.5 font-mono text-[11px] font-medium ${badge.classes}`}>
                      {badge.label}
                    </span>
                  </div>
                  <strong className="font-mono text-[15px] font-medium tabular-nums text-sg-primary">
                    {amountText(voucher.amount_usdc)} USDC
                  </strong>
                </div>

                <p className="m-0 text-xs text-sg-secondary">
                  <span className="font-medium capitalize text-sg-primary">{reasonText}</span>
                  {" · "}
                  <span className="font-mono tabular-nums">GL {voucher.debit_gl_code}</span>
                  {" · "}
                  <span className="font-mono">{voucher.cost_center}</span>
                </p>

                {tab === "queue" ? (
                  <>
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs tabular-nums text-sg-secondary">
                      <span>Clearing 2010</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-medium text-sg-softblock">
                        Expires in {Math.floor(remaining / 60)}:{String(remaining % 60).padStart(2, "0")}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>Balance diff {amountText(voucher.simulated_balance_diff_usdc)} USDC</span>
                      <span aria-hidden="true">·</span>
                      <span>Velocity {voucher.velocity_count_60s}/5</span>
                    </div>

                    <p className="m-0 text-xs font-medium text-sg-secondary">
                      Awaiting CFO approval or rejection via Telegram.
                    </p>
                  </>
                ) : (
                  <details className="rounded-xl border border-sg-divider bg-sg-canvas px-3.5 py-0.5">
                    <summary className="flex min-h-[44px] items-center text-xs font-medium text-sg-secondary hover:text-sg-primary">
                      {elapsed ? "Approval window elapsed" : voucher.status.replaceAll("_", " ")} · Inspection details
                    </summary>
                    <div className="space-y-2 pb-3 pt-1 text-xs text-sg-secondary">
                      <p className="m-0 tabular-nums">
                        Balance difference {amountText(voucher.simulated_balance_diff_usdc)} USDC · Velocity{" "}
                        {voucher.velocity_count_60s}/5
                      </p>
                      <div className="flex flex-wrap items-center gap-2">
                        <code className="break-all rounded-md bg-sg-forest px-2.5 py-1.5 font-mono text-[11px] text-[#A7DFB0]">
                          {voucher.memo_hash}
                        </code>
                        <button
                          type="button"
                          className="sg-btn"
                          onClick={() => copyHash(voucher.tx_id, voucher.memo_hash)}
                        >
                          {copiedId === voucher.tx_id ? "Hash copied" : "Copy hash"}
                        </button>
                      </div>
                    </div>
                  </details>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
