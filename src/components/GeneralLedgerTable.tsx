"use client";

import { useState } from "react";
import type { ExportFormat } from "@/lib/ledger-csv";
import type { GeneralLedgerRow } from "@/lib/types";
import { amountText, type Snapshot } from "@/lib/workspace";
import { Modal } from "./Modal";

type GeneralLedgerTableProps = {
  s: Snapshot;
  loading: boolean;
  error: string;
  retry: () => void;
  download: (format: ExportFormat) => void;
  busy: boolean;
};

type JournalGroup = {
  journalId: string;
  timestamp: string;
  vendorName: string;
  agentId: string;
  approvalMode: string;
  solscanUrl: string;
  rows: GeneralLedgerRow[];
};

const exportOptions: readonly [ExportFormat, string][] = [
  ["csv", "Audit CSV"],
  ["quickbooks", "QuickBooks"],
  ["xero", "Xero"],
];

function groupByJournal(entries: GeneralLedgerRow[]): JournalGroup[] {
  const groups = new Map<string, JournalGroup>();
  for (const row of entries) {
    const existing = groups.get(row.journal_id);
    if (existing) {
      existing.rows.push(row);
    } else {
      groups.set(row.journal_id, {
        journalId: row.journal_id,
        timestamp: row.timestamp,
        vendorName: row.vendor_name,
        agentId: row.agent_id,
        approvalMode: row.approval_mode,
        solscanUrl: row.solscan_url,
        rows: [row],
      });
    }
  }
  return Array.from(groups.values());
}

export function GeneralLedgerTable({
  s,
  loading,
  error,
  retry,
  download,
  busy,
}: GeneralLedgerTableProps) {
  const [selectedId, setSelectedId] = useState("");
  const [copiedHash, setCopiedHash] = useState(false);

  const entry = s.entries.find((item) => item.entry_id === selectedId);
  const voucher = entry ? s.txs.find((item) => item.tx_id === entry.tx_id) : undefined;
  const groups = groupByJournal(s.entries);

  const [totalDebitMicro, totalCreditMicro] = s.entries.reduce(
    ([debit, credit], row) => [
      debit + Math.round(Number(row.debit_usdc) * 1e6),
      credit + Math.round(Number(row.credit_usdc) * 1e6),
    ],
    [0, 0],
  );
  const isBalanced = totalDebitMicro === totalCreditMicro;
  const diffUsdc = Math.abs(totalDebitMicro - totalCreditMicro) / 1e6;

  // Count gas fee once per settled journal so audit metadata does not double-count debit/credit rows.
  const settledFees = new Map<string, number>();
  for (const row of s.entries) {
    if (row.gas_fee_sol !== null && !settledFees.has(row.journal_id)) {
      settledFees.set(row.journal_id, Number(row.gas_fee_sol));
    }
  }
  const totalGasFeeSol = Array.from(settledFees.values()).reduce((sum, fee) => sum + fee, 0);

  function copyMemoHash(hash: string) {
    if (typeof navigator !== "undefined" && navigator.clipboard) {
      void navigator.clipboard.writeText(hash).then(() => {
        setCopiedHash(true);
        setTimeout(() => setCopiedHash(false), 1800);
      });
    }
  }

  return (
    <section
      aria-labelledby="general-ledger-heading"
      className="mt-6 mb-4 overflow-hidden rounded-2xl border border-sg-control/60 bg-sg-surface"
    >
      <header className="flex flex-wrap items-center justify-between gap-4 border-b border-sg-divider bg-sg-elevated px-5 py-4 sm:px-6">
        <div>
          <h2
            id="general-ledger-heading"
            className="m-0 font-tight text-xl font-medium leading-tight tracking-[-0.025em] text-sg-primary sm:text-2xl"
          >
            General ledger
          </h2>
          <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs tabular-nums text-sg-secondary">
            <span>
              {groups.length} {groups.length === 1 ? "journal" : "journals"} ({s.entries.length} lines)
            </span>
            <span
              className={`inline-flex rounded-md border px-2 py-0.5 font-mono text-[11px] font-medium ${
                isBalanced
                  ? "border-sg-approved/40 bg-sg-approved-bg text-sg-approved"
                  : "border-sg-hardblock/40 bg-sg-hardblock-bg text-sg-hardblock"
              }`}
            >
              {isBalanced ? "Balanced ($0.00 diff)" : `Out of balance ($${amountText(diffUsdc)} diff)`}
            </span>
            {settledFees.size > 0 && (
              <span>Audit gas metadata: {totalGasFeeSol.toFixed(6)} SOL</span>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {exportOptions.map(([format, label]) => (
            <button
              key={format}
              type="button"
              className="sg-btn-outline"
              disabled={busy}
              onClick={() => download(format)}
            >
              {label}
            </button>
          ))}
        </div>
      </header>

      {loading ? (
        <div className="px-6 py-12 text-center text-sm text-sg-secondary">
          Loading double-entry ledger and verifying debit and credit totals...
        </div>
      ) : error ? (
        <div role="alert" className="m-5 rounded-xl border border-sg-hardblock bg-sg-hardblock-bg p-4 text-sm text-sg-hardblock">
          <p className="font-semibold">Unable to load General Ledger</p>
          <p className="mt-1">{error}</p>
          <button type="button" onClick={retry} className="sg-btn mt-3">
            Retry ledger
          </button>
        </div>
      ) : groups.length === 0 ? (
        <div className="flex flex-col items-center justify-center px-6 py-10 text-center">
          <p className="m-0 max-w-[52ch] text-sm text-sg-secondary">
            No settled journals posted yet. Approved AI agent transfers post balanced debit and credit lines here once confirmed on Solana Devnet.
          </p>
        </div>
      ) : (
        <>
          <div className="hidden overflow-x-auto md:block">
            <table className="w-full min-w-[740px] border-collapse text-left text-[13px]">
              <thead>
                <tr className="bg-sg-canvas text-sg-secondary">
                  <th scope="col" className="border-b border-sg-divider px-5 py-3 text-xs font-medium">
                    Journal / UTC
                  </th>
                  <th scope="col" className="border-b border-sg-divider px-4 py-3 text-xs font-medium">
                    Vendor
                  </th>
                  <th scope="col" className="border-b border-sg-divider px-4 py-3 text-xs font-medium">
                    Cost center
                  </th>
                  <th scope="col" className="border-b border-sg-divider px-4 py-3 text-xs font-medium">
                    GL account
                  </th>
                  <th scope="col" className="border-b border-sg-divider px-4 py-3 text-right text-xs font-medium">
                    Debit (USDC)
                  </th>
                  <th scope="col" className="border-b border-sg-divider px-4 py-3 text-right text-xs font-medium">
                    Credit (USDC)
                  </th>
                  <th scope="col" className="border-b border-sg-divider px-5 py-3 text-xs font-medium">
                    Audit
                  </th>
                </tr>
              </thead>
              <tbody>
                {groups.map((group, groupIndex) => {
                  const altBg = groupIndex % 2 === 1 ? "bg-[#FAF5EC]" : "bg-sg-surface";
                  return group.rows.map((row, rowIndex) => {
                    const isFirst = rowIndex === 0;
                    const isLast = rowIndex === group.rows.length - 1;
                    const isDebit = Number(row.debit_usdc) > 0;
                    const isCredit = Number(row.credit_usdc) > 0;

                    return (
                      <tr
                        key={row.entry_id}
                        className={`${altBg} ${isLast ? "border-b border-sg-divider" : "border-b border-sg-divider/40"}`}
                      >
                        <td className="px-5 py-3 font-mono text-xs tabular-nums text-sg-primary">
                          {isFirst ? (
                            <>
                              <div className="flex items-center gap-1.5">
                                <span className="font-semibold">{row.journal_id}</span>
                                <span className="rounded bg-sg-elevated px-1.5 py-0.5 text-[10px] font-medium text-sg-secondary">
                                  {row.approval_mode}
                                </span>
                              </div>
                              <small className="mt-0.5 block font-sans text-xs text-sg-secondary">
                                {new Date(row.timestamp).toISOString().slice(0, 19).replace("T", " ")}
                              </small>
                            </>
                          ) : (
                            <span className="pl-2 text-[11px] text-[#63605B]">↳ Offsetting entry</span>
                          )}
                        </td>

                        <td className="px-4 py-3 text-sg-primary">
                          {isFirst ? (
                            <>
                              <span className="font-medium">{row.vendor_name}</span>
                              <small className="mt-0.5 block font-mono text-xs text-sg-secondary">{row.agent_id}</small>
                            </>
                          ) : (
                            <span className="text-xs text-[#63605B]">Treasury settlement</span>
                          )}
                        </td>

                        <td className="px-4 py-3 font-mono text-xs tabular-nums text-sg-primary">
                          {row.cost_center}
                        </td>

                        <td className={`px-4 py-3 text-sg-primary ${isFirst ? "" : "pl-7"}`}>
                          <div className="flex items-center gap-1.5">
                            <span
                              className={`inline-flex rounded px-1.5 py-0.5 font-mono text-[10px] font-medium ${
                                isDebit
                                  ? "bg-sg-approved-bg text-sg-approved"
                                  : "bg-[#EDE4D6] text-[#4D4B47]"
                              }`}
                            >
                              {isDebit ? "DR" : "CR"}
                            </span>
                            <span className="font-mono font-semibold tabular-nums">{row.gl_code}</span>
                          </div>
                          <small className="mt-0.5 block text-xs text-sg-secondary">{row.account_name}</small>
                        </td>

                        <td
                          className={`px-4 py-3 text-right font-mono tabular-nums ${
                            isDebit ? "font-semibold text-sg-primary" : "text-[#63605B]"
                          }`}
                        >
                          {amountText(row.debit_usdc)}
                        </td>

                        <td
                          className={`px-4 py-3 text-right font-mono tabular-nums ${
                            isCredit ? "font-semibold text-sg-primary" : "text-[#63605B]"
                          }`}
                        >
                          {amountText(row.credit_usdc)}
                        </td>

                        <td className="px-5 py-3">
                          {isFirst ? (
                            <div className="flex flex-wrap items-center gap-2">
                              <button
                                type="button"
                                className="sg-btn"
                                onClick={() => {
                                  setCopiedHash(false);
                                  setSelectedId(row.entry_id);
                                }}
                              >
                                Memo
                              </button>
                              {row.solscan_url && (
                                <a
                                  href={row.solscan_url}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="inline-flex min-h-[44px] items-center px-1 text-xs font-medium text-sg-primary underline"
                                >
                                  Solscan
                                </a>
                              )}
                            </div>
                          ) : (
                            <span className="sr-only">Paired with {row.journal_id}</span>
                          )}
                        </td>
                      </tr>
                    );
                  });
                })}
              </tbody>
            </table>
          </div>

          <ul className="m-0 list-none divide-y divide-sg-divider p-0 md:hidden">
            {groups.map((group) => {
              const firstRow = group.rows[0];
              return (
                <li key={group.journalId} className="space-y-3 bg-sg-surface px-4 py-4">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-xs font-semibold text-sg-primary">
                          {group.journalId}
                        </span>
                        <span className="rounded bg-sg-elevated px-1.5 py-0.5 font-mono text-[10px] font-medium text-sg-secondary">
                          {group.approvalMode}
                        </span>
                      </div>
                      <p className="m-0 mt-1 text-sm font-medium text-sg-primary">{group.vendorName}</p>
                    </div>
                    <span className="font-mono text-[11px] text-sg-secondary">
                      {new Date(group.timestamp).toISOString().slice(0, 19).replace("T", " ")}
                    </span>
                  </div>

                  <div className="space-y-1.5 rounded-xl border border-sg-divider bg-sg-canvas p-3">
                    {group.rows.map((row) => {
                      const isDebit = Number(row.debit_usdc) > 0;
                      return (
                        <div key={row.entry_id} className="flex items-center justify-between gap-2 text-xs">
                          <div className="min-w-0">
                            <span
                              className={`mr-1.5 inline-flex rounded px-1.5 py-0.5 font-mono text-[10px] font-medium ${
                                isDebit
                                  ? "bg-sg-approved-bg text-sg-approved"
                                  : "bg-[#EDE4D6] text-[#4D4B47]"
                              }`}
                            >
                              {isDebit ? "DR" : "CR"}
                            </span>
                            <span className="font-mono font-semibold text-sg-primary">{row.gl_code}</span>{" "}
                            <span className="text-sg-secondary">{row.account_name}</span>
                          </div>
                          <span className="shrink-0 font-mono font-semibold tabular-nums text-sg-primary">
                            {isDebit ? amountText(row.debit_usdc) : amountText(row.credit_usdc)}
                          </span>
                        </div>
                      );
                    })}
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      className="sg-btn flex-1"
                      onClick={() => {
                        setCopiedHash(false);
                        setSelectedId(firstRow.entry_id);
                      }}
                    >
                      Inspect SPL Memo
                    </button>
                    {group.solscanUrl && (
                      <a
                        href={group.solscanUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="sg-btn-outline no-underline"
                      >
                        Solscan
                      </a>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        </>
      )}

      <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-sg-divider bg-sg-elevated px-5 py-3.5 text-[13px] tabular-nums sm:px-6">
        <div className="flex flex-wrap items-center gap-x-5 gap-y-1">
          <span>
            Total debit <strong className="font-mono text-sg-primary">{amountText(totalDebitMicro / 1e6)}</strong> USDC
          </span>
          <span>
            Total credit <strong className="font-mono text-sg-primary">{amountText(totalCreditMicro / 1e6)}</strong> USDC
          </span>
        </div>
        <span className="text-xs text-sg-secondary">Single functional currency: USDC</span>
      </footer>

      {entry && (
        <Modal title={entry.journal_id} close={() => setSelectedId("")}>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-sg-secondary">
            <span className="font-medium text-sg-primary">{entry.approval_mode} approval</span>
            <span aria-hidden="true">·</span>
            <span className="tabular-nums">
              Network fee: {entry.gas_fee_sol === null ? "unavailable" : `${entry.gas_fee_sol} SOL`}
            </span>
          </div>

          <div className="sg-dark-surface rounded-xl bg-sg-forest p-4">
            <p className="mb-2 text-xs font-medium text-sg-forest-muted">On-chain SPL Memo payload</p>
            <pre className="m-0 overflow-x-auto rounded-lg border border-sg-canvas/15 bg-sg-primary p-3.5 font-mono text-xs leading-relaxed text-sg-canvas">
              <code className="whitespace-pre-wrap break-all">
                {JSON.stringify(voucher?.memo_payload ?? { ih: entry.memo_hash }, null, 2)}
              </code>
            </pre>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button type="button" className="sg-btn" onClick={() => copyMemoHash(entry.memo_hash)}>
              {copiedHash ? "Hash copied" : "Copy memo hash"}
            </button>
            {entry.solscan_url && (
              <a
                href={entry.solscan_url}
                rel="noreferrer"
                target="_blank"
                className="sg-btn-primary no-underline"
              >
                View on Solscan
              </a>
            )}
          </div>
        </Modal>
      )}
    </section>
  );
}
