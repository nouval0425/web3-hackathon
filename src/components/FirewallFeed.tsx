"use client";

import { useEffect, useState } from "react";
import { amountText, type Snapshot, type Voucher } from "@/lib/workspace";

type FirewallFeedProps = {
  s: Snapshot;
  now: number;
  loading: boolean;
  error: string;
  retry: () => void;
  routeSignal: { tab: "queue" | "log"; seq: number };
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

function explainReason(voucher: Voucher): string {
  if (voucher.status === "APPROVED" && voucher.block_reason_code) {
    if (voucher.block_reason_code === "UNWHITELISTED_VENDOR" && voucher.debit_gl_code === "6199") {
      return "Approved once by CFO and routed to fallback GL 6199 (CC-GEN)";
    }
    return "Approved by CFO after Zone 2 soft-block review";
  }
  switch (voucher.block_reason_code) {
    case "AMOUNT_THRESHOLD":
      return "Amount exceeds $10.00 auto-approve limit";
    case "UNWHITELISTED_VENDOR":
      return "Vendor address is not on the approved whitelist";
    case "UNAUTHORIZED_GL_CODE":
      return "Vendor GL code sits outside this agent's allowed cost center";
    case "EXCEEDS_HARD_CAP":
      return "Amount exceeds $200.00 per-transaction hard cap";
    case "VELOCITY_LIMIT":
      return "Exceeded 5 transactions per 60-second sliding window";
    case "MALICIOUS_CPI":
      return "Blocked malicious CPI or unauthorized instruction trace";
    case "BALANCE_DIFF_MISMATCH":
      return "Simulated net vault balance diff exceeded claimed amount";
    case "AGENT_FROZEN":
      return "Agent policy PDA is currently frozen";
    default:
      return voucher.status === "APPROVED"
        ? "Passed Layer 1 LiteSVM checks and 2-of-2 co-signing"
        : voucher.status.replaceAll("_", " ").toLowerCase();
  }
}

export function FirewallFeed({
  s,
  now,
  loading,
  error,
  retry,
  routeSignal,
}: FirewallFeedProps) {
  const [tab, setTab] = useState<"queue" | "log">("queue");
  const [copiedId, setCopiedId] = useState("");

  useEffect(() => {
    if (routeSignal.seq > 0) {
      setTab(routeSignal.tab);
    }
  }, [routeSignal.seq, routeSignal.tab]);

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
      id="firewall-feed"
      aria-labelledby="firewall-feed-heading"
      className="flex h-full min-w-0 flex-col overflow-hidden rounded-2xl border border-sg-control/60 bg-sg-surface"
    >
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-sg-divider bg-sg-elevated px-5 py-4 sm:px-6">
        <div>
          <h2
            id="firewall-feed-heading"
            className="m-0 font-tight text-xl font-medium leading-tight tracking-[-0.025em] text-sg-primary sm:text-2xl"
          >
            Firewall feed
          </h2>
          <p className="m-0 mt-0.5 text-xs text-sg-secondary">
            LiteSVM pre-execution trace and Clearing 2010 CFO queue
          </p>
        </div>

        <div role="group" aria-label="Firewall feed view" className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            aria-pressed={tab === "queue"}
            onClick={() => setTab("queue")}
            className={`inline-flex min-h-[44px] items-center gap-2 rounded-lg border-[1.4px] px-3 py-1.5 text-[13px] font-medium transition-colors duration-100 ${
              tab === "queue"
                ? "border-sg-primary bg-sg-primary text-sg-canvas"
                : "border-sg-control bg-sg-surface text-sg-primary hover:bg-sg-canvas"
            }`}
          >
            <span>Approval queue</span>
            <span
              className={`rounded px-1.5 py-0.5 font-mono text-xs tabular-nums ${
                tab === "queue"
                  ? "bg-sg-canvas/20 text-sg-canvas"
                  : pending.length > 0
                    ? "bg-sg-softblock-bg text-sg-softblock"
                    : "bg-sg-elevated text-sg-primary"
              }`}
            >
              {pending.length}
            </span>
          </button>

          <button
            type="button"
            aria-pressed={tab === "log"}
            onClick={() => setTab("log")}
            className={`inline-flex min-h-[44px] items-center gap-2 rounded-lg border-[1.4px] px-3 py-1.5 text-[13px] font-medium transition-colors duration-100 ${
              tab === "log"
                ? "border-sg-primary bg-sg-primary text-sg-canvas"
                : "border-sg-control bg-sg-surface text-sg-primary hover:bg-sg-canvas"
            }`}
          >
            <span>Inspection log</span>
            <span
              className={`rounded px-1.5 py-0.5 font-mono text-xs tabular-nums ${
                tab === "log" ? "bg-sg-canvas/20 text-sg-canvas" : "bg-sg-elevated text-sg-primary"
              }`}
            >
              {s.txs.length}
            </span>
          </button>
        </div>
      </header>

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
        <div className="flex flex-1 flex-col items-center justify-center px-6 py-10 text-center">
          <div
            className="sg-ledger-icon mb-4 flex h-[42px] w-[34px] flex-col justify-center gap-1 rounded-[4px] border border-sg-control bg-sg-elevated px-1.5"
            aria-hidden="true"
          >
            <span className="block h-[1.5px] bg-sg-control" />
            <span className="block h-[1.5px] bg-sg-control" />
            <span className="block h-[1.5px] bg-sg-control" />
          </div>
          <h3 className="m-0 font-tight text-xl font-medium tracking-[-0.02em] text-sg-primary">
            {tab === "queue" ? "No vouchers awaiting CFO approval" : "No firewall inspections yet"}
          </h3>
          <p className="mt-1.5 max-w-[40ch] text-sm text-sg-secondary">
            {tab === "queue"
              ? "Soft-blocked AI agent transfers ($10 to $200, unlisted vendors, or restricted GL codes) queue here under Clearing 2010 and are routed to Telegram for CFO approval."
              : "Send a payment instruction to the AI agent console to view live LiteSVM pre-execution firewall evaluations."}
          </p>
        </div>
      ) : (
        <ul className="m-0 max-h-[540px] list-none divide-y divide-sg-divider overflow-y-auto p-0">
          {rows.map((voucher) => {
            const remaining = voucher.expires_at
              ? Math.min(600, Math.max(0, Math.ceil((Date.parse(voucher.expires_at) - now) / 1000)))
              : 0;
            const elapsed = voucher.status === "SOFT_BLOCK" && remaining === 0;
            const badge = statusStyles(voucher.status, elapsed);
            const reasonSummary = explainReason(voucher);

            return (
              <li
                key={voucher.tx_id}
                className={`space-y-3 px-5 py-4 sm:px-6 ${tab === "queue" ? "bg-sg-elevated/45" : ""}`}
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <strong className="text-[15px] font-medium text-sg-primary">{voucher.vendor_name}</strong>
                      <span
                        className={`inline-flex rounded-md border px-2 py-0.5 font-mono text-[11px] font-medium ${badge.classes}`}
                      >
                        {badge.label}
                      </span>
                    </div>
                    <p className="m-0 mt-1 text-xs text-sg-secondary">{reasonSummary}</p>
                  </div>

                  <div className="text-right">
                    <strong className="block font-mono text-[15px] font-semibold tabular-nums text-sg-primary">
                      {amountText(voucher.amount_usdc)} USDC
                    </strong>
                    {tab === "queue" ? (
                      <span className="mt-0.5 inline-block rounded bg-sg-softblock-bg px-1.5 py-0.5 font-mono text-[11px] font-medium tabular-nums text-sg-softblock">
                        {Math.floor(remaining / 60)}:{String(remaining % 60).padStart(2, "0")} left
                      </span>
                    ) : (
                      <span className="mt-0.5 block font-mono text-[11px] tabular-nums text-sg-secondary">
                        GL {voucher.debit_gl_code} · {voucher.cost_center}
                      </span>
                    )}
                  </div>
                </div>

                <dl className="m-0 grid grid-cols-3 gap-2 rounded-xl border border-sg-divider bg-sg-canvas px-3 py-2 text-xs">
                  <div>
                    <dt className="text-[11px] text-sg-secondary">Simulated diff</dt>
                    <dd className="m-0 mt-0.5 font-mono font-medium tabular-nums text-sg-primary">
                      {amountText(voucher.simulated_balance_diff_usdc)} USDC
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[11px] text-sg-secondary">Velocity</dt>
                    <dd className="m-0 mt-0.5 font-mono font-medium tabular-nums text-sg-primary">
                      {voucher.velocity_count_60s} / 5 tx
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[11px] text-sg-secondary">{tab === "queue" ? "Clearing tag" : "Routing"}</dt>
                    <dd className="m-0 mt-0.5 font-mono font-medium tabular-nums text-sg-primary">
                      {tab === "queue" ? "GL 2010" : `GL ${voucher.debit_gl_code}`}
                    </dd>
                  </div>
                </dl>

                {tab === "queue" ? (
                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-sg-divider/80 pt-2.5 text-xs">
                    <span className="font-mono text-[11px] text-sg-secondary">
                      Target GL {voucher.debit_gl_code} · {voucher.cost_center}
                    </span>
                    <span className="font-medium text-sg-secondary">
                      Awaiting CFO approval or rejection via Telegram.
                    </span>
                  </div>
                ) : (
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <code className="min-w-0 truncate rounded-md bg-sg-forest px-2.5 py-1.5 font-mono text-[11px] text-[#A7DFB0]">
                      ih: {voucher.memo_hash.slice(0, 14)}...{voucher.memo_hash.slice(-10)}
                    </code>
                    <button
                      type="button"
                      className="sg-btn shrink-0 px-3 text-xs"
                      onClick={() => copyHash(voucher.tx_id, voucher.memo_hash)}
                    >
                      {copiedId === voucher.tx_id ? "Hash copied" : "Copy hash"}
                    </button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
