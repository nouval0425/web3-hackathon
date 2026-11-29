"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import type { PhantomWalletAdapter } from "@solana/wallet-adapter-phantom";
import { formatLedgerCsv, type ExportFormat } from "@/lib/ledger-csv";
import { getSupabaseClient } from "@/lib/supabase";
import {
  amountText,
  initialState,
  refreshSandbox,
  type Account,
  type Snapshot,
} from "@/lib/workspace";
import { AgentSimulator, type AgentToolCall, type FirewallVerdict } from "./AgentSimulator";
import { CoaModal } from "./CoaModal";
import { FirewallFeed } from "./FirewallFeed";
import { GeneralLedgerTable } from "./GeneralLedgerTable";
import { Modal } from "./Modal";
import { TelegramConfigModal } from "./TelegramConfigModal";
import { ToastStack, type ToastItem, type ToastKind } from "./ToastStack";
import { TopBar } from "./TopBar";

type FeedbackTone = "neutral" | "approved" | "softblock" | "hardblock" | "error";

type FeedbackState = {
  text: string;
  tone: FeedbackTone;
};

type FeedRouteSignal = {
  tab: "queue" | "log";
  seq: number;
};

async function api(
  path: string,
  method = "GET",
  payload?: unknown,
  extra: Record<string, string> = {},
) {
  const { data } = await getSupabaseClient().auth.getSession();
  if (!data.session) throw Error("Connect your CFO wallet to continue.");
  const response = await fetch(`/api/dashboard/${path}`, {
    method,
    cache: "no-store",
    headers: {
      "content-type": "application/json",
      authorization: `Bearer ${data.session.access_token}`,
      ...extra,
    },
    body: payload === undefined ? undefined : JSON.stringify(payload),
  });
  if (!response.ok) {
    const body = await response.json().catch(() => null);
    throw Error(body?.error ?? "Gateway request failed.");
  }
  return response;
}

function toToastPayload(text: string, tone: FeedbackTone): Omit<ToastItem, "id"> {
  if (tone === "approved") {
    const isZone1 = text.startsWith("Zone 1 auto-approved:");
    return {
      kind: "success",
      title: isZone1 ? "Zone 1 auto-approved" : "Action completed",
      body: isZone1 ? text.replace(/^Zone 1 auto-approved:\s*/i, "") : text,
    };
  }
  if (tone === "softblock") {
    return {
      kind: "warning",
      title: "Zone 2 soft-blocked",
      body: text.replace(/^Zone 2 soft-blocked[^:]*:\s*/i, ""),
      action: "Review",
      actionKey: "queue",
    };
  }
  if (tone === "hardblock") {
    const isZone3 = text.startsWith("Zone 3 hard-blocked");
    return {
      kind: "error",
      title: isZone3 ? "Zone 3 hard-blocked" : "Agent frozen",
      body: isZone3 ? text.replace(/^Zone 3 hard-blocked[^:]*:\s*/i, "") : text,
      action: "Unfreeze",
      actionKey: "unfreeze",
    };
  }
  if (tone === "error") {
    return {
      kind: "error",
      title: "Request failed",
      body: text,
    };
  }
  return {
    kind: "info" as ToastKind,
    title: "Treasury update",
    body: text,
  };
}

export function Workspace({ live }: { live: boolean }) {
  const [s, set] = useState<Snapshot>(() => initialState(!live));
  const [wallet, setWallet] = useState("");
  const adapter = useRef<PhantomWalletAdapter | null>(null);
  const [modal, open] = useState("");
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const [feedback, setFeedback] = useState<FeedbackState>({ text: "", tone: "neutral" });
  const [loadError, setLoadError] = useState("");
  const [now, tick] = useState(0);
  const [authReady, setAuthReady] = useState(!live);
  const [connected, setConnected] = useState(false);
  const [revision, update] = useState(0);
  const [stream, setStream] = useState("Connecting");
  const [feedRoute, setFeedRoute] = useState<FeedRouteSignal>({ tab: "queue", seq: 0 });
  const toastSeq = useRef(1);
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const notify = useCallback(() => update((n) => n + 1), []);
  const pushToast = useCallback((toast: Omit<ToastItem, "id">) => {
    setToasts((prev) => {
      if (prev[0] && prev[0].title === toast.title && prev[0].body === toast.body) {
        return prev;
      }
      const nextItem: ToastItem = { ...toast, id: toastSeq.current++ };
      return [nextItem, ...prev].slice(0, 6);
    });
  }, []);
  const dismissToast = useCallback((id: number) => {
    setToasts((prev) => prev.filter((item) => item.id !== id));
  }, []);
  const report = useCallback(
    (text: string, tone: FeedbackTone = "neutral") => {
      setFeedback({ text, tone });
      if (text) {
        pushToast(toToastPayload(text, tone));
      }
    },
    [pushToast],
  );
  const routeFeed = useCallback((tab: "queue" | "log") => {
    setFeedRoute((prev) => ({ tab, seq: prev.seq + 1 }));
  }, []);

  useEffect(() => {
    tick(Date.now());
    const timer = setInterval(() => tick(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!live && s.txs.length > 0) {
      set((current) => {
        const copy = structuredClone(current);
        refreshSandbox(copy, Date.now());
        return copy.velocity !== current.velocity || copy.pending !== current.pending ? copy : current;
      });
    }
  }, [now, live, s.txs.length]);

  useEffect(() => {
    if (!live) return;
    try {
      const client = getSupabaseClient();
      const { data } = client.auth.onAuthStateChange((_event, session) => {
        setAuthReady(true);
        setWallet(session?.user.id ?? "");
        if (!session) {
          set(initialState(false));
          setConnected(false);
          setLoadError("");
        } else {
          setToasts((prev) => prev.filter((item) => item.title !== "Connect CFO wallet"));
        }
      });
      return () => data.subscription.unsubscribe();
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : "Supabase configuration error.");
    }
  }, [live]);

  useEffect(() => {
    if (!live || !wallet) return;
    let active = true;
    setLoadError("");
    api("snapshot")
      .then((res) => res.json())
      .then((data: Snapshot) => {
        if (active) {
          set(data);
          setConnected(true);
          setLoadError("");
          setToasts((prev) => prev.filter((item) => item.title !== "Treasury sync failed"));
        }
      })
      .catch((err: Error) => {
        if (active) {
          setConnected(false);
          setLoadError(err.message);
        }
      });
    return () => {
      active = false;
    };
  }, [live, wallet, revision]);

  useEffect(() => {
    if (!live || !wallet || !connected) return;
    const client = getSupabaseClient();
    let channel = client.channel("treasury-workspace");
    for (const table of [
      "agent_policies",
      "transactions_ledger",
      "general_ledger",
      "chart_of_accounts",
    ]) {
      channel = channel.on("postgres_changes", { event: "*", schema: "public", table }, notify);
    }
    channel.subscribe((status) =>
      setStream(status === "SUBSCRIBED" ? "Realtime connected" : "Refreshing periodically"),
    );
    const interval = setInterval(notify, 12000);
    return () => {
      clearInterval(interval);
      void client.removeChannel(channel);
    };
  }, [live, wallet, connected, notify]);

  useEffect(() => {
    if (!live || !authReady) return;
    if (loadError) {
      pushToast({
        kind: "error",
        title: "Treasury sync failed",
        body: loadError,
        action: "Retry",
        actionKey: "retry",
      });
      return;
    }
    if (!wallet) {
      pushToast({
        kind: "info",
        title: "Connect CFO wallet",
        body: "Sign in to load the live Devnet treasury.",
      });
      return;
    }
    if (!connected) return;
    if (stream === "Realtime connected") {
      pushToast({
        kind: "success",
        title: "Realtime connected",
        body: "Synced with Supabase and Solana Devnet.",
      });
    } else if (stream === "Refreshing periodically") {
      pushToast({
        kind: "info",
        title: "Periodic sync active",
        body: "Refreshing treasury snapshot every 12s.",
      });
    }
  }, [live, authReady, wallet, connected, stream, loadError, pushToast]);

  async function run(work: () => Promise<FeedbackState | string>): Promise<boolean> {
    if (lock.current) return false;
    lock.current = true;
    setBusy(true);
    report("");
    try {
      const outcome = await work();
      if (typeof outcome === "string") {
        report(outcome, "neutral");
      } else {
        report(outcome.text, outcome.tone);
      }
      return true;
    } catch (err) {
      report(err instanceof Error ? err.message : "Request failed.", "error");
      return false;
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }

  function connect() {
    void run(async () => {
      if (!live) {
        open("wallet");
        return "";
      }
      const client = getSupabaseClient();
      if (wallet) {
        await client.auth.signOut({ scope: "local" });
        await adapter.current?.disconnect();
        return "Wallet disconnected.";
      }
      const { PhantomWalletAdapter } = await import("@solana/wallet-adapter-phantom");
      const provider = adapter.current ?? new PhantomWalletAdapter();
      adapter.current = provider;
      await provider.connect();
      if (!provider.publicKey) throw Error("Unlock Phantom and connect your CFO wallet.");
      const injected =
        (
          window as unknown as {
            phantom?: { solana?: { signIn?: (input: unknown) => Promise<unknown> } };
            solana?: { signIn?: (input: unknown) => Promise<unknown> };
          }
        ).phantom?.solana ??
        (
          window as unknown as {
            solana?: { signIn?: (input: unknown) => Promise<unknown> };
          }
        ).solana;
      const { error } = await client.auth.signInWithWeb3({
        chain: "solana",
        statement: "Sign in to review SpendGuard treasury payments.",
        wallet:
          injected && typeof injected.signIn === "function"
            ? (injected as never)
            : {
                publicKey: provider.publicKey,
                signMessage: (bytes) => provider.signMessage(bytes),
              },
      });
      if (error) throw error;
      return "Checking CFO access.";
    });
  }

  const loadingLive = live && Boolean(wallet) && !connected && !loadError;
  const disabled = busy || (live && !connected);

  const handleAgentVerdict = useCallback(
    (verdict: FirewallVerdict, toolCall: AgentToolCall | null) => {
      const vendor = toolCall?.arguments.vendor_name ?? "vendor";
      const amount = toolCall ? amountText(toolCall.arguments.amount) : "";
      const glCode = toolCall?.arguments.gl_code ?? "";
      if (verdict.status === "APPROVED") {
        routeFeed("log");
        report(
          `Zone 1 auto-approved: ${amount ? `${amount} USDC to ${vendor} ` : ""}settled on Solana Devnet${glCode ? ` (GL ${glCode})` : ""}.`,
          "approved",
        );
        return;
      }
      if (verdict.status === "SOFT_BLOCK") {
        routeFeed("queue");
        const reason = (verdict.block_reason_code ?? "POLICY_REVIEW").replaceAll("_", " ").toLowerCase();
        report(
          `Zone 2 soft-blocked (${reason}): ${amount ? `${amount} USDC held ` : "held "}under Clearing 2010 and sent to Telegram for CFO approval.`,
          "softblock",
        );
        return;
      }
      if (verdict.status === "HARD_BLOCK") {
        routeFeed("log");
        const reason = (verdict.block_reason_code ?? "POLICY_VIOLATION").replaceAll("_", " ").toLowerCase();
        report(
          `Zone 3 hard-blocked (${reason}): transfer rejected before signing and agent frozen on-chain.`,
          "hardblock",
        );
        return;
      }
      if (verdict.status === "SIMULATING") {
        routeFeed("log");
        report("Transaction broadcast to Solana Devnet. Confirming finality...", "neutral");
        return;
      }
      if (verdict.status === "ERROR" || verdict.status === "REJECTED") {
        routeFeed("log");
        report(verdict.error ?? "Transfer rejected by firewall.", "error");
      }
    },
    [report, routeFeed],
  );

  function saveAccount(account: Account) {
    return run(async () => {
      if (!account.account_name.trim()) throw Error("Enter an account name.");
      if (live) {
        await api("coa", "POST", account);
        notify();
      } else {
        if (s.accounts.some((item) => item.gl_code === account.gl_code)) {
          throw Error("That GL code already exists.");
        }
        set({
          ...s,
          accounts: [...s.accounts, account].sort((a, b) => a.gl_code.localeCompare(b.gl_code)),
        });
      }
      return { tone: "approved", text: `Account ${account.gl_code} added to Master CoA.` };
    });
  }

  function removeAccount(code: string) {
    void run(async () => {
      if (live) {
        await api(`coa?gl_code=${encodeURIComponent(code)}`, "DELETE");
        notify();
      } else {
        if (s.entries.some((entry) => entry.gl_code === code)) {
          throw Error("Account has posted journals.");
        }
        set({
          ...s,
          accounts: s.accounts.filter((item) => item.gl_code !== code || item.is_system_default),
        });
      }
      return { tone: "neutral", text: `Account ${code} deleted from Master CoA.` };
    });
  }

  function downloadCsv(format: ExportFormat) {
    void run(async () => {
      const blob = live
        ? await (await api(`export?format=${format}`)).blob()
        : new Blob([formatLedgerCsv(s.entries, format)], { type: "text/csv" });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = `spendguard-${live ? "" : "sandbox-"}${format}.csv`;
      anchor.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      return { tone: "approved", text: `Exported ${format.toUpperCase()} ledger CSV.` };
    });
  }

  function provisionVault() {
    void run(async () => {
      const { Transaction } = await import("@solana/web3.js");
      const { PhantomWalletAdapter } = await import("@solana/wallet-adapter-phantom");
      const provider = adapter.current ?? new PhantomWalletAdapter();
      adapter.current = provider;
      await provider.connect();
      const prepared = await (await api("provision", "POST", {})).json();
      const signed = await provider.signTransaction(
        Transaction.from(Buffer.from(prepared.wire, "base64")),
      );
      const confirmed = await (
        await api("provision", "POST", { signed: signed.serialize().toString("base64") })
      ).json();
      notify();
      return { tone: "approved", text: `Devnet vault & agent policy initialized: ${confirmed.signature}` };
    });
  }

  function toggleFreeze() {
    void run(async () => {
      const wasFrozen = s.policy.is_frozen;
      if (live && wasFrozen) {
        const { Transaction } = await import("@solana/web3.js");
        const { PhantomWalletAdapter } = await import("@solana/wallet-adapter-phantom");
        const provider = adapter.current ?? new PhantomWalletAdapter();
        adapter.current = provider;
        await provider.connect();
        const prepared = await (await api("unfreeze", "POST", {})).json();
        const signed = await provider.signTransaction(
          Transaction.from(Buffer.from(prepared.wire, "base64")),
        );
        await api("unfreeze", "POST", { signed: signed.serialize().toString("base64") });
        notify();
      } else if (live) {
        await api("freeze", "POST", { agent_id: s.policy.agent_id, reason: "CFO kill switch" });
        notify();
      } else {
        set({ ...s, policy: { ...s.policy, is_frozen: !wasFrozen } });
      }
      open("");
      return wasFrozen
        ? { tone: "approved", text: `Agent ${s.policy.agent_id} unfrozen and ready for new payments.` }
        : { tone: "hardblock", text: `Agent ${s.policy.agent_id} frozen. All outgoing payments halted.` };
    });
  }

  const pendingCount = s.txs.filter(
    (voucher) => voucher.status === "SOFT_BLOCK" && voucher.expires_at !== null && Date.parse(voucher.expires_at) > now,
  ).length;

  const dailySettledUsdc =
    s.entries.reduce((sum, row) => sum + Math.round(Number(row.debit_usdc) * 1e6), 0) / 1e6;

  const handleToastAction = useCallback(
    (item: ToastItem) => {
      if (item.actionKey === "retry") {
        notify();
        dismissToast(item.id);
        return;
      }
      if (item.actionKey === "queue") {
        routeFeed("queue");
        document.getElementById("firewall-feed")?.scrollIntoView({ behavior: "smooth", block: "nearest" });
        return;
      }
      if (item.actionKey === "unfreeze") {
        report("");
        open("freeze");
      }
    },
    [notify, dismissToast, routeFeed, report],
  );

  return (
    <div className="flex min-h-screen flex-col bg-sg-canvas text-sg-primary">
      <TopBar
        live={live}
        frozen={s.policy.is_frozen}
        wallet={wallet}
        accountCount={s.accounts.length}
        disabled={disabled}
        busy={busy}
        connect={connect}
        onOpenModal={(name) => {
          report("");
          open(name);
        }}
      />

      <main id="main" aria-labelledby="workspace-title" className="flex-1">
        <section className={`sg-ws-banner ${s.policy.is_frozen ? "sg-ws-banner-frozen" : ""}`}>
          <div className="sg-hero-grain" aria-hidden="true" />

          <div className="relative z-10 mx-auto w-[min(1260px,calc(100%-32px))] pb-9 pt-4 sm:w-[min(1260px,calc(100%-56px))] sm:pb-10 sm:pt-5 lg:w-[min(1260px,calc(100%-80px))]">
            <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
              <div>
                <div className="flex flex-wrap items-center gap-2.5">
                  <h1
                    id="workspace-title"
                    className="m-0 font-tight text-[clamp(30px,3.2vw,44px)] font-medium leading-[1.02] tracking-[-0.03em] text-sg-primary"
                  >
                    Treasury workspace
                  </h1>
                  <span
                    className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-medium ${
                      live && !connected
                        ? "border-sg-control bg-sg-canvas/85 text-sg-secondary"
                        : s.policy.is_frozen
                          ? "border-sg-hardblock bg-sg-hardblock-bg text-sg-hardblock"
                          : "border-sg-approved bg-sg-approved-bg text-sg-approved"
                    }`}
                  >
                    <span
                      aria-hidden="true"
                      className={`h-2 w-2 rounded-full ${
                        live && !connected
                          ? "bg-sg-control"
                          : s.policy.is_frozen
                            ? "bg-sg-hardblock"
                            : "bg-sg-approved"
                      }`}
                    />
                    {live && !connected
                      ? "Awaiting CFO access"
                      : s.policy.is_frozen
                        ? "Agent frozen"
                        : "Agent active"}
                  </span>
                </div>

                <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-sg-primary/80 sm:text-[13px]">
                  <span className="font-mono font-medium text-sg-primary">
                    {s.policy.agent_id} · {s.policy.cost_center}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="tabular-nums">
                    Settled today: <strong>${amountText(dailySettledUsdc)}</strong> / $1,000.00 daily cap
                  </span>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {live && connected && s.usdc === null && (
                  <button
                    type="button"
                    className="sg-btn-primary"
                    disabled={disabled}
                    onClick={provisionVault}
                  >
                    Initialize Devnet vault
                  </button>
                )}

                <button
                  type="button"
                  className={s.policy.is_frozen ? "sg-btn-primary" : "sg-btn-danger"}
                  disabled={disabled}
                  onClick={() => {
                    report("");
                    open("freeze");
                  }}
                >
                  {s.policy.is_frozen ? "Unfreeze agent" : "Emergency freeze"}
                </button>
              </div>
            </div>
          </div>

          <div className="sg-ws-notch" aria-hidden="true">
            <svg className="block h-full w-full" viewBox="0 0 1440 62" preserveAspectRatio="none">
              <path
                d="M0 62 H1062 C1092 62 1098 54 1116 34 C1138 9 1146 1 1178 1 H1440 V62 Z"
                fill="#FBF6EF"
              />
            </svg>
          </div>
        </section>

        <div className="mx-auto w-[min(1260px,calc(100%-32px))] pb-12 pt-3 sm:w-[min(1260px,calc(100%-56px))] lg:w-[min(1260px,calc(100%-80px))]">
          <section
            aria-label="Treasury balances and velocity limits"
            className="grid grid-cols-1 divide-y divide-sg-divider border-b border-sg-divider pb-5 sm:grid-cols-2 sm:divide-y-0 lg:grid-cols-12 lg:divide-x"
          >
            <div className="py-3 sm:pr-5 lg:col-span-4 lg:py-2 lg:pr-6">
              <div className="flex items-center justify-between gap-2 text-xs text-sg-secondary">
                <span className="font-medium">Treasury vault</span>
                <span className="shrink-0 whitespace-nowrap rounded bg-sg-elevated px-1.5 py-0.5 font-mono text-[11px] font-medium tabular-nums text-sg-primary">
                  GL 1010
                </span>
              </div>
              <div className="mt-1.5 flex items-baseline gap-2">
                <strong className="font-tight text-[clamp(30px,3vw,42px)] font-medium leading-none tracking-[-0.03em] tabular-nums text-sg-primary">
                  {amountText(s.usdc)}
                </strong>
                <span className="text-xs font-medium text-sg-secondary">USDC</span>
              </div>
            </div>

            <div className="py-3 sm:pl-5 lg:col-span-3 lg:px-6 lg:py-2">
              <div className="flex items-center justify-between gap-2 text-xs text-sg-secondary">
                <span className="font-medium">Pending commitments</span>
                <span className="shrink-0 whitespace-nowrap rounded bg-sg-elevated px-1.5 py-0.5 font-mono text-[11px] font-medium tabular-nums text-sg-primary">
                  GL 2010
                </span>
              </div>
              <div className="mt-1.5 flex flex-wrap items-baseline gap-2">
                <strong
                  className={`font-tight text-[clamp(26px,2.5vw,34px)] font-medium leading-none tracking-[-0.03em] tabular-nums ${
                    pendingCount > 0 ? "text-sg-softblock" : "text-sg-primary"
                  }`}
                >
                  {live && !wallet ? "Unavailable" : amountText(s.pending)}
                </strong>
                <span className="text-xs font-medium text-sg-secondary">USDC</span>
                {pendingCount > 0 && (
                  <button
                    type="button"
                    onClick={() => routeFeed("queue")}
                    className="ml-auto inline-flex min-h-[44px] items-center rounded-lg border border-sg-softblock/40 bg-sg-softblock-bg px-2.5 py-1 font-mono text-xs font-medium text-sg-softblock hover:underline"
                  >
                    {pendingCount} awaiting CFO
                  </button>
                )}
              </div>
            </div>

            <div className="py-3 sm:border-t sm:border-sg-divider sm:pr-5 lg:col-span-3 lg:border-t-0 lg:px-6 lg:py-2">
              <div className="flex items-center justify-between gap-2 text-xs text-sg-secondary">
                <span className="font-medium">Network reserve</span>
                <span className="shrink-0 whitespace-nowrap rounded bg-sg-elevated px-1.5 py-0.5 font-mono text-[11px] font-medium tabular-nums text-sg-primary">
                  GL 1020
                </span>
              </div>
              <div className="mt-1.5 flex items-baseline gap-1.5">
                <strong className="font-tight text-[clamp(24px,2.3vw,32px)] font-medium leading-none tracking-[-0.03em] tabular-nums text-sg-primary">
                  {amountText(s.sol, 3)}
                </strong>
                <span className="text-xs font-medium text-sg-secondary">SOL</span>
              </div>
            </div>

            <div className="py-3 sm:border-t sm:border-sg-divider sm:pl-5 lg:col-span-2 lg:border-t-0 lg:py-2 lg:pl-6">
              <div className="flex items-center justify-between gap-2 text-xs text-sg-secondary">
                <span className="font-medium">60s velocity</span>
                <span className="font-mono text-xs font-medium tabular-nums text-sg-primary">
                  {s.velocity} / 5
                </span>
              </div>
              <div
                className="mt-3 grid grid-cols-5 gap-1.5"
                role="meter"
                aria-label="Transactions in the last 60 seconds"
                aria-valuemin={0}
                aria-valuemax={5}
                aria-valuenow={Math.min(5, s.velocity)}
              >
                {[1, 2, 3, 4, 5].map((step) => {
                  const filled = s.velocity >= step;
                  const segClass = !filled
                    ? "bg-sg-divider"
                    : s.velocity >= 5
                      ? "bg-sg-hardblock"
                      : s.velocity >= 4
                        ? "bg-sg-softblock"
                        : "bg-sg-primary";
                  return <span key={step} className={`h-2.5 rounded-sm ${segClass}`} aria-hidden="true" />;
                })}
              </div>
              <p className="m-0 mt-1.5 text-[11px] text-sg-secondary">
                {s.velocity >= 5 ? "Hard-block on next tx" : "Sliding rate guard"}
              </p>
            </div>
          </section>

          <div className="mt-5 grid grid-cols-1 gap-6 lg:grid-cols-12">
            <div className="min-w-0 lg:col-span-5">
              <AgentSimulator
                s={s}
                live={live}
                busy={disabled}
                onRefresh={notify}
                onVerdict={handleAgentVerdict}
                onUnfreeze={() => {
                  report("");
                  open("freeze");
                }}
              />
            </div>
            <div className="min-w-0 lg:col-span-7">
              <FirewallFeed
                s={s}
                now={now}
                loading={loadingLive}
                error={loadError}
                retry={notify}
                routeSignal={feedRoute}
              />
            </div>
          </div>

          <GeneralLedgerTable
            s={s}
            download={downloadCsv}
            busy={disabled}
            loading={loadingLive}
            error={loadError}
            retry={notify}
          />
        </div>
      </main>

      <footer className="border-t border-sg-primary/15 bg-sg-canvas py-7">
        <div className="mx-auto flex w-[min(1260px,calc(100%-32px))] flex-col gap-4 sm:w-[min(1260px,calc(100%-56px))] md:flex-row md:items-center md:justify-between lg:w-[min(1260px,calc(100%-80px))]">
          <div>
            <Link
              href="/"
              aria-label="SpendGuard home"
              className="inline-flex min-h-[44px] items-center no-underline"
            >
              <img
                src="/logo-spendguard.png?v=2"
                alt="SpendGuard"
                width={874}
                height={144}
                className="h-6 w-auto object-contain"
              />
            </Link>
            <p className="m-0 text-xs text-sg-secondary">
              Two-stage accounting: 2010 off-GL commitments to balanced USDC double-entry general ledger.
            </p>
          </div>
          <nav aria-label="Workspace footer links" className="flex flex-wrap items-center gap-x-5 gap-y-1">
            <Link
              href="/"
              className="inline-flex min-h-[44px] items-center text-sm font-medium text-sg-primary no-underline hover:underline"
            >
              Landing Overview
            </Link>
            <a
              href="/actions.json"
              className="inline-flex min-h-[44px] items-center text-sm font-medium text-sg-primary no-underline hover:underline"
            >
              Actions JSON
            </a>
            <a
              href="/api/health"
              className="inline-flex min-h-[44px] items-center text-sm font-medium text-sg-primary no-underline hover:underline"
            >
              API Health
            </a>
          </nav>
        </div>
      </footer>

      {modal === "coa" && (
        <CoaModal
          accounts={s.accounts}
          loading={loadingLive}
          close={() => open("")}
          save={saveAccount}
          remove={removeAccount}
          busy={busy}
          message={feedback.text}
          isError={feedback.tone === "error"}
        />
      )}

      {modal === "telegram" && (
        <TelegramConfigModal close={() => open("")} live={live} configured={s.telegram} />
      )}

      {modal === "wallet" && (
        <Modal title="CFO wallet" close={() => open("")}>
          <p className="text-sm text-sg-secondary">
            This workspace uses local test balances. A configured Devnet workspace connects your CFO wallet through Phantom using Sign-In With Solana.
          </p>
        </Modal>
      )}

      {modal === "freeze" && (
        <Modal title={s.policy.is_frozen ? "Unfreeze agent?" : "Freeze agent?"} close={() => open("")}>
          <p className="text-sm text-sg-secondary">
            {s.policy.is_frozen
              ? `Allow ${s.policy.agent_id} to submit new payments through the firewall.`
              : `Stop all new payments from ${s.policy.agent_id} immediately.`}
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={busy}
              className={s.policy.is_frozen ? "sg-btn-primary" : "sg-btn-danger"}
              onClick={toggleFreeze}
            >
              Confirm {s.policy.is_frozen ? "unfreeze" : "freeze"}
            </button>
            <button type="button" className="sg-btn" onClick={() => open("")}>
              Cancel
            </button>
          </div>
          {feedback.text && (
            <p role={feedback.tone === "error" ? "alert" : "status"} className="text-sm text-sg-secondary">
              {feedback.text}
            </p>
          )}
        </Modal>
      )}

      <div className="pointer-events-none fixed left-1/2 top-2.5 z-50 -translate-x-1/2">
        <ToastStack items={toasts} onDismiss={dismissToast} onAction={handleToastAction} />
      </div>
    </div>
  );
}
