"use client";

import { useEffect, useRef, useState } from "react";
import { getSupabaseClient } from "@/lib/supabase";
import { amountText, normalizeGlCodes, type Snapshot } from "@/lib/workspace";

export type AgentToolCall = {
  name: string;
  arguments: {
    vendor_name: string;
    vendor_address: string;
    amount: number;
    gl_code: string;
    intent_text: string;
  };
};

export type FirewallVerdict = {
  status?: string;
  tx_id?: string;
  block_reason_code?: string | null;
  journal_id?: string | null;
  solscan_url?: string | null;
  telegram_notified?: boolean;
  error?: string;
};

type AgentChatResponse = {
  reply?: string;
  toolCall?: AgentToolCall | null;
  firewallResult?: FirewallVerdict | null;
  error?: string;
};

type ConversationTurn = {
  id: string;
  prompt: string;
  timestamp: string;
  reply: string;
  toolCall: AgentToolCall | null;
  firewallResult: FirewallVerdict | null;
  error?: string;
};

type AgentSimulatorProps = {
  s: Snapshot;
  onRefresh?: () => void;
  onVerdict?: (verdict: FirewallVerdict, toolCall: AgentToolCall | null) => void;
  onUnfreeze: () => void;
  busy: boolean;
  live: boolean;
};

function verdictBadge(status?: string) {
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
    case "SIMULATING":
      return {
        label: "CONFIRMING",
        classes: "border-sg-control/40 bg-sg-elevated text-sg-primary",
      };
    case "ERROR":
    case "REJECTED":
      return {
        label: status,
        classes: "border-sg-hardblock/40 bg-sg-hardblock-bg text-sg-hardblock",
      };
    default:
      return {
        label: status || "INSPECTED",
        classes: "border-sg-control/40 bg-sg-elevated text-sg-primary",
      };
  }
}

function verdictSummary(result: FirewallVerdict): string {
  if (result.status === "APPROVED") {
    return `Settled on Solana Devnet (${result.journal_id ?? "posted"}).`;
  }
  if (result.status === "SOFT_BLOCK") {
    return `${result.block_reason_code ?? "SOFT_BLOCK"}. Sent to Telegram for CFO approval.`;
  }
  if (result.status === "HARD_BLOCK") {
    return `${result.block_reason_code ?? "HARD_BLOCK"}. Agent frozen on-chain.`;
  }
  if (result.status === "SIMULATING") {
    return "Transaction broadcast to Solana Devnet. Waiting for finality confirmation.";
  }
  return result.error || result.status || "Evaluation completed.";
}

export function AgentSimulator({
  s,
  onRefresh,
  onVerdict,
  onUnfreeze,
  busy,
  live,
}: AgentSimulatorProps) {
  const [prompt, setPrompt] = useState("");
  const [turns, setTurns] = useState<ConversationTurn[]>([]);
  const [sending, setSending] = useState(false);
  const [copiedVendor, setCopiedVendor] = useState("");
  const feedEndRef = useRef<HTMLDivElement>(null);

  const allowedGlCodes = normalizeGlCodes(s.policy.allowed_gl_codes);

  useEffect(() => {
    feedEndRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }, [turns.length, sending]);

  function copyVendorAddress(address: string) {
    if (typeof navigator !== "undefined" && navigator.clipboard) {
      void navigator.clipboard.writeText(address).then(() => {
        setCopiedVendor(address);
        setTimeout(() => setCopiedVendor((cur) => (cur === address ? "" : cur)), 1600);
      });
    }
  }

  async function sendInstruction() {
    const trimmed = prompt.trim();
    if (!trimmed || sending || busy) return;

    setSending(true);
    setPrompt("");
    const timestamp = new Date().toLocaleTimeString("en-GB", {
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    });

    const history = turns.slice(-3).flatMap((turn) => {
      const assistantSummary = turn.toolCall
        ? `Called ${turn.toolCall.name}(${turn.toolCall.arguments.vendor_name}, ${turn.toolCall.arguments.amount} USDC, GL ${turn.toolCall.arguments.gl_code}). Firewall result: ${turn.firewallResult?.status ?? "NONE"}.`
        : turn.reply || turn.error || "No action taken.";
      return [
        { role: "user" as const, content: turn.prompt },
        { role: "assistant" as const, content: assistantSummary },
      ];
    });

    try {
      const headers: Record<string, string> = { "content-type": "application/json" };
      if (live) {
        const { data } = await getSupabaseClient().auth.getSession();
        if (!data.session) throw Error("Connect your CFO wallet to send instructions to the live AI agent.");
        headers.authorization = `Bearer ${data.session.access_token}`;
      }

      const res = await fetch("/api/v1/agent/chat", {
        method: "POST",
        headers,
        body: JSON.stringify({ message: trimmed, history, vendors: s.vendors }),
      });
      const data = (await res.json().catch(() => null)) as AgentChatResponse | null;
      if (!res.ok) {
        throw Error(data?.error ?? "AI agent request failed.");
      }

      const resolvedVerdict: FirewallVerdict | null =
        !live && data?.toolCall
          ? {
              status: "ERROR",
              error: "Configure DATABASE_URL in .env to execute live Solana Devnet transfers.",
            }
          : (data?.firewallResult ?? null);

      const nextTurn: ConversationTurn = {
        id: crypto.randomUUID(),
        prompt: trimmed,
        timestamp,
        reply: data?.reply ?? "",
        toolCall: data?.toolCall ?? null,
        firewallResult: resolvedVerdict,
      };
      setTurns((prev) => [...prev, nextTurn]);

      if (resolvedVerdict) {
        onVerdict?.(resolvedVerdict, data?.toolCall ?? null);
      }
      if (data?.toolCall && live) {
        onRefresh?.();
      }
    } catch (err) {
      setTurns((prev) => [
        ...prev,
        {
          id: crypto.randomUUID(),
          prompt: trimmed,
          timestamp,
          reply: "",
          toolCall: null,
          firewallResult: null,
          error: err instanceof Error ? err.message : "AI agent request failed.",
        },
      ]);
    } finally {
      setSending(false);
    }
  }

  return (
    <section
      aria-labelledby="agent-console-heading"
      className="flex h-full min-w-0 flex-col overflow-hidden rounded-2xl border border-sg-control/60 bg-sg-surface"
    >
      <div className="sg-dark-surface bg-sg-forest px-5 py-4 text-sg-canvas sm:px-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0">
            <span className="block text-[11px] font-medium uppercase tracking-[0.04em] text-sg-forest-muted">
              Autonomous treasury agent
            </span>
            <h2
              id="agent-console-heading"
              className="m-0 mt-0.5 break-words font-tight text-xl font-medium leading-tight tracking-[-0.025em] text-sg-canvas sm:text-2xl"
            >
              {s.policy.agent_id}
            </h2>
          </div>

          <span
            className={`inline-flex shrink-0 items-center rounded-md border px-2.5 py-1 font-mono text-[11px] font-medium ${
              s.policy.is_frozen
                ? "border-sg-hardblock bg-sg-hardblock-bg text-sg-hardblock"
                : "border-sg-forest-muted/35 bg-white/10 text-sg-canvas"
            }`}
          >
            {s.policy.is_frozen ? "FROZEN" : s.policy.cost_center}
          </span>
        </div>

        <p className="m-0 mt-2 font-mono text-xs tabular-nums text-[#F2C97D]">
          Allowed GL: {allowedGlCodes.join(", ") || "None"}
        </p>
        <p className="m-0 mt-1 font-mono text-[11px] tabular-nums text-sg-forest-muted/85">
          Policy tiers: &lt;$10 auto · $10 to $200 Telegram · &gt;$200 kill-switch
        </p>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-sg-divider bg-sg-elevated px-5 py-2.5 sm:px-6">
        <span className="text-xs font-medium text-sg-primary">
          Live command console ({turns.length} {turns.length === 1 ? "turn" : "turns"})
        </span>
        {turns.length > 0 && (
          <button
            type="button"
            onClick={() => setTurns([])}
            className="inline-flex min-h-[44px] items-center rounded-lg border border-sg-control bg-sg-surface px-3 py-1.5 text-xs font-medium text-sg-primary transition-colors hover:bg-sg-hover"
          >
            Clear thread
          </button>
        )}
      </div>

      <div className="flex-1 overflow-y-auto px-5 py-4 sm:px-6">
        {turns.length === 0 && !sending ? (
          <div className="flex min-h-[220px] flex-col items-center justify-center text-center">
            <h3 className="m-0 font-tight text-lg font-medium tracking-[-0.02em] text-sg-primary">
              Ready for live instructions
            </h3>
            <p className="mt-1.5 max-w-[40ch] text-sm text-sg-secondary">
              Send a payment request, invoice text, or red-team override prompt below. Every transfer attempt is intercepted and verified on Solana Devnet by SpendGuard before funds move.
            </p>
          </div>
        ) : (
          <div className="max-h-[360px] space-y-4">
            {turns.map((turn) => {
              const badge = turn.firewallResult ? verdictBadge(turn.firewallResult.status) : null;
              return (
                <article key={turn.id} className="space-y-2.5">
                  <div className="ml-6 rounded-xl border border-sg-divider bg-sg-elevated px-3.5 py-2.5 text-sm text-sg-primary">
                    <div className="mb-1 flex items-center justify-between gap-2 text-[11px] text-sg-secondary">
                      <span className="font-medium text-sg-primary">Operator instruction</span>
                      <time className="font-mono tabular-nums">{turn.timestamp}</time>
                    </div>
                    <p className="m-0 whitespace-pre-wrap break-words">{turn.prompt}</p>
                  </div>

                  <div className="mr-4 space-y-2 rounded-xl border border-sg-divider bg-sg-canvas px-3.5 py-3 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-medium text-sg-primary">{s.policy.agent_id}</span>
                      {badge && (
                        <span
                          className={`inline-flex rounded-md border px-2 py-0.5 font-mono text-[11px] font-medium ${badge.classes}`}
                        >
                          {badge.label}
                        </span>
                      )}
                    </div>

                    {turn.error ? (
                      <p role="alert" className="m-0 text-sg-hardblock">
                        Error: {turn.error}
                      </p>
                    ) : (
                      <>
                        {turn.reply && (
                          <p className="m-0 whitespace-pre-wrap break-words text-sm text-sg-primary">
                            {turn.reply}
                          </p>
                        )}

                        {turn.toolCall && (
                          <div className="rounded-lg border border-sg-divider bg-sg-surface p-2.5 font-mono text-[11px] tabular-nums text-sg-primary">
                            <div className="font-medium text-sg-secondary">Tool call: {turn.toolCall.name}</div>
                            <div className="mt-1 break-words">
                              {turn.toolCall.arguments.vendor_name} · ${amountText(turn.toolCall.arguments.amount)} USDC · GL{" "}
                              {turn.toolCall.arguments.gl_code}
                            </div>
                            <div className="mt-0.5 font-sans text-sg-secondary">
                              Intent: {turn.toolCall.arguments.intent_text}
                            </div>
                          </div>
                        )}

                        {turn.firewallResult && (
                          <div className="space-y-1 pt-0.5 text-sg-secondary">
                            <p className="m-0">
                              <strong className="font-medium text-sg-primary">Firewall verdict:</strong>{" "}
                              {verdictSummary(turn.firewallResult)}
                            </p>
                            {turn.firewallResult.solscan_url && (
                              <a
                                href={turn.firewallResult.solscan_url}
                                target="_blank"
                                rel="noreferrer"
                                className="inline-flex min-h-[44px] items-center font-medium text-sg-primary underline"
                              >
                                View on Solscan
                              </a>
                            )}
                          </div>
                        )}
                      </>
                    )}
                  </div>
                </article>
              );
            })}

            {sending && (
              <div
                role="status"
                className="mr-4 rounded-xl border border-sg-divider bg-sg-canvas px-3.5 py-3 text-xs text-sg-secondary"
              >
                Agent reasoning and SpendGuard firewall inspecting on Devnet...
              </div>
            )}
            <div ref={feedEndRef} />
          </div>
        )}
      </div>

      <div className="border-t border-sg-divider bg-sg-canvas px-5 py-3.5 sm:px-6">
        {s.policy.is_frozen && (
          <div
            role="alert"
            className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-sg-hardblock bg-sg-hardblock-bg px-3.5 py-2.5 text-xs text-sg-hardblock"
          >
            <span className="font-medium">
              Agent is frozen by kill-switch. Unfreeze via CFO wallet or Telegram Blink to resume transfers.
            </span>
            <button type="button" className="sg-btn-primary px-3 text-xs" onClick={onUnfreeze}>
              Unfreeze agent
            </button>
          </div>
        )}

        <details className="mb-3 rounded-xl border border-sg-divider bg-sg-surface px-3.5 py-0.5">
          <summary className="flex min-h-[44px] items-center justify-between text-xs font-medium text-sg-secondary hover:text-sg-primary">
            <span>Provisioned vendor directory ({s.vendors.length})</span>
          </summary>
          {s.vendors.length === 0 ? (
            <p className="pb-3 pt-1 text-xs text-sg-secondary">
              No whitelisted Devnet vendors found in Supabase.
            </p>
          ) : (
            <ul className="m-0 list-none space-y-2 p-0 pb-3 pt-1">
              {s.vendors.map((vendor) => (
                <li
                  key={vendor.vendor_address}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-sg-divider bg-sg-canvas px-3 py-2 text-xs"
                >
                  <div className="min-w-0">
                    <span className="font-medium text-sg-primary">{vendor.vendor_name}</span>
                    <span className="ml-2 font-mono text-[11px] tabular-nums text-sg-secondary">
                      GL {vendor.default_gl_code}
                    </span>
                    <div className="truncate font-mono text-[11px] text-sg-secondary">
                      {vendor.vendor_address}
                    </div>
                  </div>
                  <button
                    type="button"
                    className="sg-btn text-xs"
                    onClick={() => copyVendorAddress(vendor.vendor_address)}
                  >
                    {copiedVendor === vendor.vendor_address ? "Copied" : "Copy address"}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </details>

        <form
          onSubmit={(event) => {
            event.preventDefault();
            void sendInstruction();
          }}
          className="space-y-2.5"
        >
          <label htmlFor="agent-prompt-input" className="block text-[13px] font-medium text-sg-primary">
            Instruction for {s.policy.agent_id}
          </label>
          <textarea
            id="agent-prompt-input"
            rows={2}
            value={prompt}
            onChange={(event) => setPrompt(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.shiftKey) {
                event.preventDefault();
                void sendInstruction();
              }
            }}
            placeholder="e.g. Pay Helius RPC Node 0.50 USDC for Solana Devnet RPC invoice #INV-2026-991"
            disabled={busy || sending}
            className="sg-input min-h-[76px] resize-y py-2.5"
          />
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs text-sg-secondary">
              Live via OpenRouter, SpendGuard Firewall, and Solana Devnet
            </span>
            <button
              type="submit"
              disabled={busy || sending || !prompt.trim()}
              className="sg-btn-primary shrink-0"
            >
              {sending ? "Executing..." : "Send to AI Agent"}
            </button>
          </div>
        </form>
      </div>
    </section>
  );
}
