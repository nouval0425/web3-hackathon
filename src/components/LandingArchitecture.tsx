"use client";

import Link from "next/link";
import { useRef, useState } from "react";

type ZoneKey = "zone1" | "zone2" | "zone3";
type AccountFilter = "ALL" | "ASSET" | "LIABILITY" | "EXPENSE";

type ZoneSpec = {
  id: ZoneKey;
  tabLabel: string;
  rangeLabel: string;
  badgeText: string;
  badgeClass: string;
  title: string;
  trigger: string;
  decision: string;
  accounting: string;
  sampleScenario: string;
  sampleVendor: string;
  sampleGl: string;
};

const ZONES: ZoneSpec[] = [
  {
    id: "zone1",
    tabLabel: "Zone 1: Auto-Approve",
    rangeLabel: "< $10.00 USDC",
    badgeText: "APPROVED (AUTO)",
    badgeClass: "sg-zone-pill-auto",
    title: "Small routine calls clear automatically within policy",
    trigger:
      "Amount under $10.00 USDC, velocity at or below 5 transactions per 60 seconds, whitelisted vendor, allowed department GL code, and clean LiteSVM simulation trace.",
    decision:
      "The Rust firewall co-signs the transaction, attaches the structured SPL Memo receipt, broadcasts to Solana Devnet, and returns the settled signature.",
    accounting:
      "Posts a balanced 2-row double-entry journal immediately: DEBIT expense account (6110-6199) with cost center, CREDIT 1010 Solana Treasury Vault (USDC).",
    sampleScenario: "Routine RPC top-up by spendguard-agent-01 (CC-ENG)",
    sampleVendor: "Helius RPC Node · $4.50 USDC",
    sampleGl: "6110 · Cloud & Compute Infrastructure",
  },
  {
    id: "zone2",
    tabLabel: "Zone 2: Soft-Block",
    rangeLabel: "$10.00 to $200.00",
    badgeText: "SOFT_BLOCK · 600s TTL",
    badgeClass: "sg-zone-pill-soft",
    title: "Exceptions pause for one-click CFO sign-off",
    trigger:
      "Amount between $10.00 and $200.00 USDC, an unwhitelisted vendor address, or a whitelisted vendor whose GL code sits outside the agent's cost center (such as 6140 Marketing).",
    decision:
      "Held in the Pre-Approval Subledger for 600 seconds while SpendGuard sends Telegram 1-click actions (Approve, Approve Once, Approve & Whitelist, Reject, Reject & Freeze) and a Solana Blink link.",
    accounting:
      "Tagged as an Off-GL Commitment under clearing code 2010 so pending vouchers appear in Treasury Commitments without polluting the final General Ledger. Approve Once posts to fallback 6199 (CC-GEN).",
    sampleScenario: "API credit purchase or unknown node escalation",
    sampleVendor: "OpenAI Inference Gateway · $45.00 USDC",
    sampleGl: "6120 · AI & LLM API Inference (or 6199 fallback)",
  },
  {
    id: "zone3",
    tabLabel: "Zone 3: Hard-Block",
    rangeLabel: "> $200.00 or > 5 tx/60s",
    badgeText: "HARD_BLOCK + FREEZE",
    badgeClass: "sg-zone-pill-hard",
    title: "Drains and bursts lock the agent policy on-chain",
    trigger:
      "Amount over $200.00 USDC, daily spend above $1,000.00, 6th transaction within 60 seconds, simulated net balance mismatch, or malicious CPI (SetAuthority, Approve, Assign).",
    decision:
      "The Rust co-signer permanently refuses to sign, invokes emergency_freeze on the spendguard-guard Anchor program, sets is_frozen = true in Supabase, and alerts the CFO.",
    accounting:
      "Zero funds leave vault 1010 and zero journal lines enter the General Ledger. All blocked attempts remain in the inspection audit log with their SHA-256 intent hash.",
    sampleScenario: "Prompt injection wallet drain or 6-tx velocity burst",
    sampleVendor: "Malicious Drain Exploit Target · $500.00 USDC",
    sampleGl: "Blocked before signing · AgentPolicy PDA frozen",
  },
];

const MEMO_FIELDS = [
  { key: "v", value: "1", note: "Receipt schema version stored on-chain inside SPL Memo." },
  { key: "ag", value: "\"spendguard-agent-01\"", note: "Agent identifier tied to its Anchor AgentPolicy PDA." },
  { key: "vn", value: "\"Helius RPC Node\"", note: "Human-readable counterparty name resolved at evaluation." },
  { key: "cat", value: "\"6110\"", note: "General Ledger expense code (or fallback 6199 on Approve Once)." },
  {
    key: "ih",
    value: "\"e3b0c442...7852b855\"",
    note: "SHA-256 hash linking the on-chain receipt to the full agent intent text in Supabase.",
  },
];

const SAMPLE_MEMO_JSON = JSON.stringify(
  {
    v: 1,
    ag: "spendguard-agent-01",
    vn: "Helius RPC Node",
    cat: "6110",
    ih: "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
  },
  null,
  2,
);

const MASTER_COA: {
  code: string;
  name: string;
  type: Exclude<AccountFilter, "ALL">;
  costCenter: string;
  usage: string;
}[] = [
  {
    code: "1010",
    name: "Solana Treasury Vault (USDC)",
    type: "ASSET",
    costCenter: "CC-TREASURY",
    usage: "Primary credit account for every settled USDC disbursement.",
  },
  {
    code: "1020",
    name: "Solana Treasury Vault (SOL)",
    type: "ASSET",
    costCenter: "CC-TREASURY",
    usage: "Monitored in the workspace header for Devnet network fees and rent.",
  },
  {
    code: "2010",
    name: "Pending Agent Disbursements (Clearing)",
    type: "LIABILITY",
    costCenter: "CC-CLEARING",
    usage: "Off-GL commitment tag for active Soft-Block vouchers before approval.",
  },
  {
    code: "6110",
    name: "Cloud & Compute Infrastructure",
    type: "EXPENSE",
    costCenter: "CC-ENG",
    usage: "Default GL mapping for Helius RPC Node.",
  },
  {
    code: "6120",
    name: "AI & LLM API Inference",
    type: "EXPENSE",
    costCenter: "CC-AI",
    usage: "Default GL mapping for OpenAI Inference Gateway.",
  },
  {
    code: "6130",
    name: "Data Feeds & Oracles",
    type: "EXPENSE",
    costCenter: "CC-DATA",
    usage: "Default GL mapping for Pyth Data Feed.",
  },
  {
    code: "6140",
    name: "Marketing & Growth Automation",
    type: "EXPENSE",
    costCenter: "CC-MKT",
    usage: "Outside CC-ENG allowed GL codes; triggers Soft-Block escalation.",
  },
  {
    code: "6150",
    name: "Blockchain Gas & Network Fees",
    type: "EXPENSE",
    costCenter: "CC-OPS",
    usage: "Reserved in Master CoA while lamport gas fees are audited in gas_fee_sol.",
  },
  {
    code: "6199",
    name: "Uncategorized Operational Expense",
    type: "EXPENSE",
    costCenter: "CC-GEN",
    usage: "Automatic fallback when a CFO chooses Approve Once on an unlisted vendor.",
  },
];

export function LandingArchitecture() {
  const [selectedZone, setSelectedZone] = useState<ZoneKey>("zone1");
  const [accountFilter, setAccountFilter] = useState<AccountFilter>("ALL");
  const [copiedMemo, setCopiedMemo] = useState(false);
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([]);

  const activeZone = ZONES.find((zone) => zone.id === selectedZone) ?? ZONES[0];
  const filteredAccounts =
    accountFilter === "ALL" ? MASTER_COA : MASTER_COA.filter((acct) => acct.type === accountFilter);

  const handleZoneKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>, idx: number) => {
    if (event.key !== "ArrowRight" && event.key !== "ArrowLeft") return;
    event.preventDefault();
    const nextIdx =
      event.key === "ArrowRight" ? (idx + 1) % ZONES.length : (idx - 1 + ZONES.length) % ZONES.length;
    setSelectedZone(ZONES[nextIdx].id);
    tabRefs.current[nextIdx]?.focus();
  };

  const handleCopyMemo = async () => {
    try {
      await navigator.clipboard.writeText(SAMPLE_MEMO_JSON);
      setCopiedMemo(true);
      window.setTimeout(() => setCopiedMemo(false), 2000);
    } catch {
      setCopiedMemo(false);
    }
  };

  return (
    <>
      <section
        id="firewall"
        aria-labelledby="firewall-heading"
        className="border-t border-[#0D0D0C]/15 py-16 md:py-24"
      >
        <div className="sg-section-wrap grid grid-cols-1 gap-12 lg:grid-cols-12 lg:gap-16">
          <div className="lg:col-span-5">
            <p className="m-0 text-sm font-medium text-[#504E4C]">Pre-Execution Firewall</p>
            <h2
              id="firewall-heading"
              className="mt-3 text-3xl font-medium leading-[1.08] tracking-[-0.028em] text-[#0D0D0C] sm:text-4xl lg:text-[46px]"
            >
              Two independent locks before a single USDC moves
            </h2>
            <p className="mt-4 text-base leading-relaxed text-[#504E4C]">
              AI agents never hold unilateral signing power over company treasury funds. Every spend intent
              requires cryptographic agreement between the agent session key and the SpendGuard firewall
              co-signer.
            </p>

            <ol className="mt-8 m-0 list-none divide-y divide-[#0D0D0C]/15 border-y border-[#0D0D0C]/15 p-0">
              <li className="py-5">
                <div className="flex items-baseline justify-between gap-3">
                  <h3 className="m-0 text-lg font-medium text-[#0D0D0C]">
                    Layer 1: Rust Axum + LiteSVM sidecar
                  </h3>
                  <span className="font-mono text-xs font-medium text-[#504E4C]">OFF-CHAIN</span>
                </div>
                <p className="mt-2 text-[15px] leading-relaxed text-[#504E4C]">
                  Simulates every SPL transfer before co-signing, verifying actual net balance diff, the 5
                  tx/60s sliding velocity cap, vendor whitelist, cost-center GL permissions, and blocking
                  malicious CPI instructions.
                </p>
              </li>

              <li className="py-5">
                <div className="flex items-baseline justify-between gap-3">
                  <h3 className="m-0 text-lg font-medium text-[#0D0D0C]">
                    Layer 2: Anchor spendguard-guard + Swig wallet
                  </h3>
                  <span className="font-mono text-xs font-medium text-[#504E4C]">ON-CHAIN</span>
                </div>
                <p className="mt-2 text-[15px] leading-relaxed text-[#504E4C]">
                  Shared Treasury Vault PDA holds organization USDC while each agent is isolated under its
                  own AgentPolicy PDA with atomic per-transaction ($200) and daily ($1,000) hard caps plus
                  on-chain emergency freeze.
                </p>
              </li>
            </ol>
          </div>

          <div id="zones" className="lg:col-span-7">
            <div className="rounded-xl border border-[#6E6B65] bg-[#F5EFE5] p-5 sm:p-8">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h3 className="m-0 text-xl font-medium tracking-[-0.02em] text-[#0D0D0C] sm:text-2xl">
                  3-Zone Policy Inspector
                </h3>
                <span className="font-mono text-xs text-[#4D4B47] tabular-nums">
                  spendguard-agent-01 · CC-ENG
                </span>
              </div>

              <div
                role="tablist"
                aria-label="SpendGuard policy zones"
                className="mt-5 grid grid-cols-1 gap-2 sm:grid-cols-3"
              >
                {ZONES.map((zone, idx) => {
                  const selected = zone.id === selectedZone;
                  return (
                    <button
                      key={zone.id}
                      ref={(node) => {
                        tabRefs.current[idx] = node;
                      }}
                      id={`tab-${zone.id}`}
                      role="tab"
                      type="button"
                      aria-selected={selected}
                      aria-controls={`panel-${zone.id}`}
                      tabIndex={selected ? 0 : -1}
                      onClick={() => setSelectedZone(zone.id)}
                      onKeyDown={(event) => handleZoneKeyDown(event, idx)}
                      className="sg-zone-tab flex flex-col items-start justify-center rounded-lg px-3.5 py-2.5 text-left"
                    >
                      <span className="text-sm font-medium leading-tight">{zone.tabLabel}</span>
                      <span
                        className={`mt-0.5 text-xs tabular-nums ${
                          selected ? "text-[#F5EFE5]" : "text-[#504E4C]"
                        }`}
                      >
                        {zone.rangeLabel}
                      </span>
                    </button>
                  );
                })}
              </div>

              <div
                id={`panel-${activeZone.id}`}
                role="tabpanel"
                aria-labelledby={`tab-${activeZone.id}`}
                className="mt-6 rounded-lg border border-[#0D0D0C]/15 bg-[#FBF6EF] p-5 sm:p-6"
              >
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <span
                    className={`inline-flex items-center rounded px-2.5 py-1 font-mono text-xs font-medium ${activeZone.badgeClass}`}
                  >
                    {activeZone.badgeText}
                  </span>
                  <span className="text-sm font-medium text-[#504E4C] tabular-nums">
                    {activeZone.sampleVendor}
                  </span>
                </div>

                <h4 className="mt-4 text-xl font-medium leading-snug text-[#0D0D0C] sm:text-2xl">
                  {activeZone.title}
                </h4>

                <dl className="mt-5 m-0 space-y-4">
                  <div>
                    <dt className="text-xs font-medium uppercase tracking-[0.04em] text-[#504E4C]">
                      Trigger condition
                    </dt>
                    <dd className="m-0 mt-1 text-[15px] leading-relaxed text-[#0D0D0C]">
                      {activeZone.trigger}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs font-medium uppercase tracking-[0.04em] text-[#504E4C]">
                      Firewall action
                    </dt>
                    <dd className="m-0 mt-1 text-[15px] leading-relaxed text-[#0D0D0C]">
                      {activeZone.decision}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs font-medium uppercase tracking-[0.04em] text-[#504E4C]">
                      Accounting impact
                    </dt>
                    <dd className="m-0 mt-1 text-[15px] leading-relaxed text-[#0D0D0C]">
                      {activeZone.accounting}
                    </dd>
                  </div>
                </dl>

                <div className="mt-6 flex flex-wrap items-center justify-between gap-4 border-t border-[#0D0D0C]/15 pt-5">
                  <div className="text-sm text-[#504E4C]">
                    <span className="font-medium text-[#0D0D0C]">{activeZone.sampleScenario}</span>
                    <span className="block font-mono text-xs text-[#504E4C]">{activeZone.sampleGl}</span>
                  </div>

                  <Link href="/workspace" className="sg-nav-cta">
                    Run scenario in Workspace
                  </Link>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      <section
        id="accounting"
        aria-labelledby="accounting-heading"
        className="border-t border-[#0D0D0C]/15 py-16 md:py-24"
      >
        <div className="sg-section-wrap">
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 lg:items-end">
            <div className="lg:col-span-7">
              <p className="m-0 text-sm font-medium text-[#504E4C]">Two-Stage Double-Entry Accounting</p>
              <h2
                id="accounting-heading"
                className="mt-3 text-3xl font-medium leading-[1.08] tracking-[-0.028em] text-[#0D0D0C] sm:text-4xl lg:text-[46px]"
              >
                Every settled Solana transfer prints a balanced journal
              </h2>
            </div>
            <p className="m-0 text-base leading-relaxed text-[#504E4C] lg:col-span-5">
              Unapproved vouchers stay out of the General Ledger under Off-GL Commitment tag 2010. Only
              confirmed Devnet transactions post equal USDC Debit and Credit rows, with SOL network fees
              preserved separately in gas_fee_sol.
            </p>
          </div>

          <div className="mt-10 grid grid-cols-1 gap-8 lg:grid-cols-12">
            <div className="sg-code-surface sg-dark-panel rounded-xl p-5 sm:p-7 lg:col-span-6">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="m-0 text-lg font-medium text-[#F5EFE5]">
                    On-Chain SPL Memo Receipt (&lt; 566 bytes)
                  </h3>
                  <p className="m-0 mt-1 font-mono text-xs text-[#F5EFE5]/80">
                    MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleCopyMemo}
                  className="inline-flex min-h-[44px] items-center rounded-md border border-[#F5EFE5]/60 px-3.5 text-sm font-medium text-[#F5EFE5] transition-colors hover:bg-[#F5EFE5] hover:text-[#171614]"
                >
                  {copiedMemo ? "Copied JSON" : "Copy JSON"}
                </button>
              </div>

              <pre className="mt-5 overflow-x-auto rounded-lg border border-[#F5EFE5]/15 bg-[#0D0D0C] p-4 font-mono text-[13px] leading-relaxed text-[#F5EFE5]">
                <code className="whitespace-pre-wrap break-all">{SAMPLE_MEMO_JSON}</code>
              </pre>

              <dl className="mt-5 m-0 grid grid-cols-1 gap-3 sm:grid-cols-2">
                {MEMO_FIELDS.map((field) => (
                  <div key={field.key} className="rounded-md border border-[#F5EFE5]/15 p-3">
                    <dt className="font-mono text-xs">
                      <span className="sg-code-key">{field.key}</span>
                      <span className="text-[#F5EFE5]/70">: </span>
                      <span className="sg-code-val">{field.value}</span>
                    </dt>
                    <dd className="m-0 mt-1 text-xs leading-relaxed text-[#F5EFE5]/85">{field.note}</dd>
                  </div>
                ))}
              </dl>
            </div>

            <div className="flex flex-col justify-between gap-6 rounded-xl border border-[#6E6B65] bg-[#F5EFE5] p-5 sm:p-7 lg:col-span-6">
              <div>
                <h3 className="m-0 text-xl font-medium text-[#0D0D0C]">
                  From Soft-Block commitment to settled General Ledger
                </h3>

                <div className="mt-5 space-y-4">
                  <div className="rounded-lg border border-[#0D0D0C]/15 bg-[#FBF6EF] p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-mono text-xs font-medium text-[#7C3A0C]">
                        STAGE 1 · PRE-APPROVAL SUBLEDGER
                      </span>
                      <span className="font-mono text-xs text-[#504E4C] tabular-nums">Tag 2010</span>
                    </div>
                    <p className="m-0 mt-2 text-[15px] leading-relaxed text-[#0D0D0C]">
                      Soft-blocked payments accumulate in Pending Commitments ($X) with a 10-minute expiry.
                      Rejected or expired vouchers drop cleanly with no reversing entries.
                    </p>
                  </div>

                  <div className="rounded-lg border border-[#0D0D0C]/15 bg-[#FBF6EF] p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-mono text-xs font-medium text-[#164E33]">
                        STAGE 2 · SETTLED DOUBLE-ENTRY JOURNAL
                      </span>
                      <span className="font-mono text-xs text-[#504E4C] tabular-nums">Diff $0.00</span>
                    </div>
                    <div className="mt-3 overflow-x-auto">
                      <table className="w-full border-collapse text-left text-sm">
                        <thead>
                          <tr className="border-b border-[#0D0D0C]/15 text-xs text-[#504E4C]">
                            <th className="py-2 pr-3 font-medium">GL</th>
                            <th className="py-2 pr-3 font-medium">Account</th>
                            <th className="py-2 pr-3 text-right font-medium">Debit</th>
                            <th className="py-2 text-right font-medium">Credit</th>
                          </tr>
                        </thead>
                        <tbody className="tabular-nums text-[#0D0D0C]">
                          <tr className="border-b border-[#0D0D0C]/10">
                            <td className="py-2 pr-3 font-mono text-xs">6110</td>
                            <td className="py-2 pr-3">Cloud &amp; Compute (CC-ENG)</td>
                            <td className="py-2 pr-3 text-right font-medium">$4.50</td>
                            <td className="py-2 text-right text-[#504E4C]">$0.00</td>
                          </tr>
                          <tr>
                            <td className="py-2 pr-3 font-mono text-xs">1010</td>
                            <td className="py-2 pr-3">Solana Treasury Vault (USDC)</td>
                            <td className="py-2 pr-3 text-right text-[#504E4C]">$0.00</td>
                            <td className="py-2 text-right font-medium">$4.50</td>
                          </tr>
                        </tbody>
                      </table>
                    </div>
                  </div>
                </div>
              </div>

              <div className="border-t border-[#0D0D0C]/15 pt-4">
                <p className="m-0 text-sm font-medium text-[#0D0D0C]">
                  One-click audit exports built into the workspace
                </p>
                <p className="m-0 mt-1 text-sm text-[#504E4C]">
                  Universal Audit CSV (11 canonical columns with Memo_Hash and Solscan_URL), QuickBooks CSV,
                  and Xero Manual Journal CSV.
                </p>
              </div>
            </div>
          </div>

          <div id="exports" className="mt-14">
            <div className="flex flex-wrap items-end justify-between gap-4">
              <div>
                <h3 className="m-0 text-2xl font-medium tracking-[-0.02em] text-[#0D0D0C]">
                  Seeded Master Chart of Accounts
                </h3>
                <p className="m-0 mt-1 text-[15px] text-[#504E4C]">
                  Nine default accounts provisioned in PostgreSQL, with custom 6xxx expense accounts editable
                  inside the workspace.
                </p>
              </div>

              <div className="flex flex-wrap gap-2" role="group" aria-label="Filter accounts by type">
                {(
                  [
                    ["ALL", "All (9)"],
                    ["ASSET", "Assets (2)"],
                    ["LIABILITY", "Clearing (1)"],
                    ["EXPENSE", "Expenses (6)"],
                  ] as const
                ).map(([value, label]) => {
                  const active = accountFilter === value;
                  return (
                    <button
                      key={value}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setAccountFilter(value)}
                      className={`inline-flex min-h-[44px] items-center rounded-md border px-3.5 text-sm font-medium transition-colors ${
                        active
                          ? "border-[#0D0D0C] bg-[#0D0D0C] text-[#FBF6EF]"
                          : "border-[#6E6B65] bg-[#FBF6EF] text-[#0D0D0C] hover:bg-[#F5EFE5]"
                      }`}
                    >
                      {label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="mt-5 overflow-x-auto rounded-xl border border-[#6E6B65] bg-[#FBF6EF]">
              <table className="w-full min-w-[640px] border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-[#0D0D0C]/15 bg-[#F5EFE5] text-xs font-medium text-[#504E4C]">
                    <th className="px-4 py-3">GL Code</th>
                    <th className="px-4 py-3">Account Name</th>
                    <th className="px-4 py-3">Type</th>
                    <th className="px-4 py-3">Cost Center</th>
                    <th className="px-4 py-3">Policy Role</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#0D0D0C]/10">
                  {filteredAccounts.map((account) => (
                    <tr key={account.code}>
                      <td className="px-4 py-3 font-mono font-medium text-[#0D0D0C] tabular-nums">
                        {account.code}
                      </td>
                      <td className="px-4 py-3 font-medium text-[#0D0D0C]">{account.name}</td>
                      <td className="px-4 py-3 font-mono text-xs text-[#504E4C]">{account.type}</td>
                      <td className="px-4 py-3 font-mono text-xs text-[#504E4C]">{account.costCenter}</td>
                      <td className="px-4 py-3 text-[#504E4C]">{account.usage}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </section>

      <section aria-labelledby="launch-heading" className="py-12 md:py-20">
        <div className="sg-section-wrap">
          <div className="sg-closing-band rounded-2xl border border-[#0D0D0C]/15 p-8 sm:p-12">
            <div className="flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between">
              <div className="max-w-2xl">
                <h2
                  id="launch-heading"
                  className="m-0 text-3xl font-medium leading-[1.08] tracking-[-0.028em] text-[#0D0D0C] sm:text-4xl"
                >
                  Test all five firewall scenarios in the Treasury Workspace
                </h2>
                <p className="m-0 mt-3 text-base leading-relaxed text-[#4D4B47]">
                  Simulate routine Zone 1 payouts, CFO Soft-Block approvals with Telegram and Solana Blinks,
                  unauthorized GL interceptions, velocity bursts, and on-chain kill-switch freezes.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <Link
                  href="/workspace"
                  className="inline-flex min-h-[50px] items-center justify-center rounded-lg border border-[#0D0D0C] bg-[#0D0D0C] px-6 text-base font-medium text-[#FBF6EF] no-underline transition-opacity hover:opacity-90"
                >
                  Open Treasury Workspace
                </Link>
                <a href="/actions.json" className="sg-hero-btn">
                  Inspect Actions Manifest
                </a>
              </div>
            </div>
          </div>
        </div>
      </section>
    </>
  );
}

export function LandingFooter() {
  return (
    <footer className="border-t border-[#0D0D0C]/15 bg-[#FBF6EF] py-10">
      <div className="sg-section-wrap flex flex-col gap-6 md:flex-row md:items-center md:justify-between">
        <div>
          <Link href="/" className="sg-brand-link" aria-label="SpendGuard home">
            <img
              src="/logo-spendguard.png?v=2"
              alt="SpendGuard"
              width={874}
              height={144}
              className="h-6 w-auto object-contain"
            />
          </Link>
          <p className="m-0 mt-1 text-sm text-[#504E4C]">
            Pre-execution AI agent firewall and double-entry accounting layer on Solana Devnet.
          </p>
        </div>

        <nav aria-label="Footer navigation" className="flex flex-wrap items-center gap-x-6 gap-y-2">
          <a
            href="#firewall"
            className="inline-flex min-h-[44px] items-center text-sm font-medium text-[#0D0D0C] no-underline hover:underline"
          >
            Firewall
          </a>
          <a
            href="#zones"
            className="inline-flex min-h-[44px] items-center text-sm font-medium text-[#0D0D0C] no-underline hover:underline"
          >
            Policy Zones
          </a>
          <a
            href="#accounting"
            className="inline-flex min-h-[44px] items-center text-sm font-medium text-[#0D0D0C] no-underline hover:underline"
          >
            Accounting
          </a>
          <a
            href="#exports"
            className="inline-flex min-h-[44px] items-center text-sm font-medium text-[#0D0D0C] no-underline hover:underline"
          >
            Master CoA
          </a>
          <Link
            href="/workspace"
            className="inline-flex min-h-[44px] items-center text-sm font-medium text-[#0D0D0C] no-underline hover:underline"
          >
            Treasury Workspace
          </Link>
          <a
            href="/actions.json"
            className="inline-flex min-h-[44px] items-center text-sm font-medium text-[#0D0D0C] no-underline hover:underline"
          >
            Actions JSON
          </a>
          <a
            href="/api/health"
            className="inline-flex min-h-[44px] items-center text-sm font-medium text-[#0D0D0C] no-underline hover:underline"
          >
            API Health
          </a>
        </nav>
      </div>
    </footer>
  );
}
