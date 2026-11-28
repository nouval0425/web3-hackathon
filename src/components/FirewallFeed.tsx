"use client";

import { useState } from "react";
import { amountText, normalizeGlCodes, type Decision, type Snapshot, type Voucher } from "@/lib/workspace";

type FirewallFeedProps = {
  s: Snapshot;
  now: number;
  busy: boolean;
  loading: boolean;
  error: string;
  retry: () => void;
  decide: (id: string, decision: Decision, glCode?: string) => void;
};

function statusStyles(status: Voucher["status"], expired: boolean) {
  if (expired || status === "EXPIRED") {
    return {
      label: "EXPIRED",
      classes: "border-sg-control bg-sg-elevated text-sg-secondary",
    };
  }
  switch (status) {
    case "APPROVED":
      return {
        label: "APPROVED",
        classes: "border-sg-approved bg-sg-approved-bg text-sg-approved",
      };
    case "SOFT_BLOCK":
      return {
        label: "SOFT BLOCK",
        classes: "border-sg-softblock bg-sg-softblock-bg text-sg-softblock",
      };
    case "HARD_BLOCK":
      return {
        label: "HARD BLOCK",
        classes: "border-sg-hardblock bg-sg-hardblock-bg text-sg-hardblock",
      };
    case "REJECTED":
      return {
        label: "REJECTED",
        classes: "border-sg-control bg-sg-elevated text-sg-primary",
      };
    default:
      return {
        label: "SIMULATING",
        classes: "border-sg-control bg-sg-elevated text-sg-primary",
      };
  }
}

export function FirewallFeed({ s, now, busy, loading, error, retry, decide }: FirewallFeedProps) {
  const [tab, setTab] = useState<"queue" | "log">("queue");
  const [codes, setCodes] = useState<Record<string, string>>({});
  const [copiedId, setCopiedId] = useState("");
  const allowedGlCodes = normalizeGlCodes(s.policy.allowed_gl_codes);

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
      className="flex h-full min-w-0 flex-col overflow-hidden rounded-md border border-sg-divider bg-sg-surface"
    >
      <header className="flex flex-wrap items-center justify-between gap-2 px-5 py-4 sm:px-6 sm:py-5">
        <h2
          id="firewall-feed-heading"
          className="font-serif text-2xl font-normal leading-tight tracking-[-0.03em] text-sg-primary sm:text-[30px]"
        >
          Firewall feed
        </h2>
        <span className="text-xs font-medium tabular-nums text-sg-secondary">
          {s.txs.length} {s.txs.length === 1 ? "request" : "requests"}
        </span>
      </header>

      <div
        role="group"
        aria-label="Firewall feed view"
        className="flex flex-wrap items-center gap-2 border-b border-sg-divider px-5 sm:px-6"
      >
        <button
          type="button"
          aria-pressed={tab === "queue"}
          onClick={() => setTab("queue")}
          className={`inline-flex min-h-[44px] items-center gap-2 border-b-2 px-3 py-2 text-[13px] font-medium transition-colors duration-150 ${
            tab === "queue"
              ? "border-sg-primary text-sg-primary"
              : "border-transparent text-sg-secondary hover:bg-sg-hover hover:text-sg-primary"
          }`}
        >
          <span>Approval queue</span>
          <span className="rounded bg-sg-elevated px-1.5 py-0.5 font-mono text-xs tabular-nums text-sg-primary">
            {pending.length}
          </span>
        </button>

        <button
          type="button"
          aria-pressed={tab === "log"}
          onClick={() => setTab("log")}
          className={`inline-flex min-h-[44px] items-center border-b-2 px-3 py-2 text-[13px] font-medium transition-colors duration-150 ${
            tab === "log"
              ? "border-sg-primary text-sg-primary"
              : "border-transparent text-sg-secondary hover:bg-sg-hover hover:text-sg-primary"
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
        <div role="alert" className="m-5 rounded border border-sg-hardblock bg-sg-hardblock-bg p-4 text-sm text-sg-hardblock">
          <p className="font-semibold">Unable to load firewall feed</p>
          <p className="mt-1">{error}</p>
          <button type="button" onClick={retry} className="sg-btn mt-3">
            Reload queue
          </button>
        </div>
      ) : rows.length === 0 ? (
        <div className="flex flex-1 flex-col items-center justify-center px-6 py-12 text-center">
          <div
            className="sg-ledger-icon mb-4 flex h-[42px] w-[34px] flex-col justify-center gap-1 rounded-[2px] border border-sg-control bg-sg-elevated px-1.5"
            aria-hidden="true"
          >
            <span className="block h-[1px] bg-sg-control" />
            <span className="block h-[1px] bg-sg-control" />
            <span className="block h-[1px] bg-sg-control" />
          </div>
          <h3 className="font-serif text-xl font-normal tracking-[-0.02em] text-sg-primary">
            {tab === "queue" ? "No vouchers to review" : "No inspections yet"}
          </h3>
          <p className="mt-1.5 max-w-[36ch] text-sm text-sg-secondary">
            {tab === "queue"
              ? "Run the Inference, Restricted GL, or Unknown vendor scenario to send a payment to the 2010 clearing queue."
              : "Run a payment from the Agent simulator to inspect its firewall evaluation and simulation metrics."}
          </p>
        </div>
      ) : (
        <ul className="max-h-[480px] divide-y divide-sg-divider overflow-y-auto">
          {rows.map((voucher) => {
            const remaining = voucher.expires_at
              ? Math.min(600, Math.max(0, Math.ceil((Date.parse(voucher.expires_at) - now) / 1000)))
              : 0;
            const elapsed = voucher.status === "SOFT_BLOCK" && remaining === 0;
            const badge = statusStyles(voucher.status, elapsed);
            const selectedWhitelistGl = codes[voucher.tx_id] ?? allowedGlCodes[0] ?? "6110";
            const reasonText = (voucher.block_reason_code ?? voucher.status)
              .replaceAll("_", " ")
              .toLowerCase();

            return (
              <li key={voucher.tx_id} className="space-y-2.5 px-5 py-4 sm:px-6">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <strong className="text-sm font-semibold text-sg-primary">{voucher.vendor_name}</strong>
                    <span className={`inline-flex rounded border px-2 py-0.5 font-mono text-[11px] font-medium ${badge.classes}`}>
                      {badge.label}
                    </span>
                  </div>
                  <strong className="font-mono text-sm font-semibold tabular-nums text-sg-primary">
                    {amountText(voucher.amount_usdc)} USDC
                  </strong>
                </div>

                <p className="text-xs text-sg-secondary">
                  <span className="capitalize font-medium text-sg-primary">{reasonText}</span>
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

                    <div className="flex flex-wrap items-end gap-2 pt-1">
                      {voucher.block_reason_code === "UNWHITELISTED_VENDOR" ? (
                        <>
                          <button
                            type="button"
                            className="sg-btn-primary"
                            disabled={busy}
                            onClick={() => decide(voucher.tx_id, "APPROVE_ONCE")}
                          >
                            Approve once (6199)
                          </button>

                          <div className="min-w-[140px]">
                            <label
                              htmlFor={`whitelist-${voucher.tx_id}`}
                              className="mb-1 block text-xs font-semibold text-sg-primary"
                            >
                              Whitelist account
                            </label>
                            <select
                              id={`whitelist-${voucher.tx_id}`}
                              value={selectedWhitelistGl}
                              onChange={(event) =>
                                setCodes((current) => ({ ...current, [voucher.tx_id]: event.target.value }))
                              }
                              className="sg-input font-mono tabular-nums"
                            >
                              {allowedGlCodes.map((code) => (
                                <option key={code} value={code}>
                                  {code}
                                </option>
                              ))}
                            </select>
                          </div>

                          <button
                            type="button"
                            className="sg-btn"
                            disabled={busy}
                            onClick={() => decide(voucher.tx_id, "APPROVE_AND_WHITELIST", selectedWhitelistGl)}
                          >
                            Approve &amp; whitelist
                          </button>
                        </>
                      ) : (
                        <button
                          type="button"
                          className="sg-btn-primary"
                          disabled={busy}
                          onClick={() => decide(voucher.tx_id, "APPROVE")}
                        >
                          Approve voucher
                        </button>
                      )}

                      <button
                        type="button"
                        className="sg-btn"
                        disabled={busy}
                        onClick={() => decide(voucher.tx_id, "REJECT")}
                      >
                        Reject
                      </button>

                      <button
                        type="button"
                        className="sg-btn-danger"
                        disabled={busy}
                        onClick={() => decide(voucher.tx_id, "REJECT_AND_FREEZE")}
                      >
                        Reject &amp; freeze
                      </button>

                      {voucher.blink && (
                        <a
                          href={voucher.blink}
                          target="_blank"
                          rel="noreferrer"
                          className="sg-btn no-underline"
                        >
                          Open Blink
                        </a>
                      )}
                    </div>
                  </>
                ) : (
                  <details className="rounded border border-sg-divider bg-sg-canvas px-3 py-0.5">
                    <summary className="flex min-h-[44px] items-center text-xs font-medium text-sg-secondary hover:text-sg-primary">
                      {elapsed ? "Approval window elapsed" : voucher.status.replaceAll("_", " ")} · Inspection details
                    </summary>
                    <div className="space-y-2 pb-3 pt-1 text-xs text-sg-secondary">
                      <p className="tabular-nums">
                        Balance difference {amountText(voucher.simulated_balance_diff_usdc)} USDC · Velocity{" "}
                        {voucher.velocity_count_60s}/5
                      </p>
                      <div className="flex flex-wrap items-center gap-2">
                        <code className="break-all rounded bg-sg-elevated px-2 py-1 font-mono text-[11px] text-sg-primary">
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
