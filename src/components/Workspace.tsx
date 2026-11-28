"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { PhantomWalletAdapter } from "@solana/wallet-adapter-phantom";
import { formatLedgerCsv, type ExportFormat } from "@/lib/ledger-csv";
import { getSupabaseClient } from "@/lib/supabase";
import {
  amountText,
  decideSandbox,
  initialState,
  refreshSandbox,
  simulate,
  type Account,
  type Decision,
  type Intent,
  type Snapshot,
} from "@/lib/workspace";
import { AgentSimulator } from "./AgentSimulator";
import { CoaModal } from "./CoaModal";
import { FirewallFeed } from "./FirewallFeed";
import { GeneralLedgerTable } from "./GeneralLedgerTable";
import { Modal } from "./Modal";
import { TelegramConfigModal } from "./TelegramConfigModal";
import { TopBar } from "./TopBar";

type FeedbackState = {
  text: string;
  isError: boolean;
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

export function Workspace({ live }: { live: boolean }) {
  const [s, set] = useState<Snapshot>(() => initialState(!live));
  const [wallet, setWallet] = useState("");
  const adapter = useRef<PhantomWalletAdapter | null>(null);
  const [modal, open] = useState("");
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const [feedback, setFeedback] = useState<FeedbackState>({ text: "", isError: false });
  const [loadError, setLoadError] = useState("");
  const [now, tick] = useState(0);
  const [connected, setConnected] = useState(false);
  const [revision, update] = useState(0);
  const [stream, setStream] = useState("Connecting");

  const notify = useCallback(() => update((n) => n + 1), []);
  const report = useCallback((text: string, isError = false) => setFeedback({ text, isError }), []);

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
        setWallet(session?.user.id ?? "");
        if (!session) {
          set(initialState(false));
          setConnected(false);
          setLoadError("");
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

  async function run(work: () => Promise<string>): Promise<boolean> {
    if (lock.current) return false;
    lock.current = true;
    setBusy(true);
    report("");
    try {
      report(await work(), false);
      return true;
    } catch (err) {
      report(err instanceof Error ? err.message : "Request failed.", true);
      return false;
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }

  async function fetchResult(
    path: string,
    payload: unknown,
    headers: Record<string, string> = {},
  ) {
    const { data } = await getSupabaseClient().auth.getSession();
    if (!data.session) throw Error("Sign in with your CFO wallet.");
    const result = await fetch(`/api/dashboard/${path}`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${data.session.access_token}`,
        ...headers,
      },
      body: JSON.stringify(payload),
    });
    const value = await result.json();
    if (!result.ok && value.status !== "HARD_BLOCK") {
      throw Error(value.error ?? "Request failed.");
    }
    return value;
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
      const injected = (
        window as unknown as {
          phantom?: { solana?: { signIn?: (input: unknown) => Promise<unknown> } };
          solana?: { signIn?: (input: unknown) => Promise<unknown> };
        }
      ).phantom?.solana ?? (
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

  function submit(intent: Intent, burst: boolean) {
    void run(async () => {
      if (!intent.vendor_address) {
        throw Error("Enter the provisioned vendor token account in Payment details.");
      }
      const copy = structuredClone(s);
      const count = burst ? 6 : 1;
      for (let n = 0; n < count; n++) {
        if (live) {
          const response = await fetchResult(
            "execute",
            { ...intent, agent_id: s.policy.agent_id, token_symbol: "USDC" },
            { "idempotency-key": crypto.randomUUID() },
          );
          notify();
          if (response.status === "SIMULATING") {
            await api(`decision?tx_id=${encodeURIComponent(response.tx_id)}`);
            notify();
          }
          if (response.status === "HARD_BLOCK") {
            return "Payment blocked. Check the inspection log.";
          }
        } else {
          await simulate(copy, intent);
          if (copy.policy.is_frozen) break;
        }
      }
      if (!live) set(copy);
      return burst ? "Burst inspected. Review the firewall feed." : "Payment inspected.";
    });
  }

  function decide(id: string, decision: Decision, code?: string) {
    void run(async () => {
      if (live) {
        await fetchResult("decision", { tx_id: id, decision, override_gl_code: code });
        notify();
      } else {
        const copy = structuredClone(s);
        decideSandbox(copy, id, decision, code);
        set(copy);
      }
      return "Voucher decision recorded.";
    });
  }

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
      return `Account ${account.gl_code} added.`;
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
      return `Account ${code} deleted.`;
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
      return "CSV exported.";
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
      return `Devnet vault & agent policy initialized: ${confirmed.signature}`;
    });
  }

  function toggleFreeze() {
    void run(async () => {
      if (live && s.policy.is_frozen) {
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
        set({ ...s, policy: { ...s.policy, is_frozen: !s.policy.is_frozen } });
      }
      open("");
      return s.policy.is_frozen ? "Agent unfrozen." : "Agent freeze requested.";
    });
  }

  const metricCells = [
    {
      label: "Treasury balance",
      code: "1010",
      value: amountText(s.usdc),
      unit: "USDC",
    },
    {
      label: "Network reserve",
      code: "1020",
      value: amountText(s.sol, 3),
      unit: "SOL",
    },
    {
      label: "Pending commitments",
      code: "2010",
      value: live && !wallet ? "Unavailable" : amountText(s.pending),
      unit: "USDC",
    },
  ];

  const passiveStatus = live
    ? wallet
      ? connected
        ? stream
        : "Loading treasury..."
      : "Connect your CFO wallet to load the treasury."
    : "";

  const statusText = busy ? "Processing..." : !feedback.isError ? feedback.text || passiveStatus : "";
  const errorText = loadError || (feedback.isError ? feedback.text : "");

  return (
    <div className="flex min-h-screen flex-col">
      <TopBar live={live} wallet={wallet} connect={connect} busy={busy} />

      <main
        id="main"
        className="mx-auto w-[min(1240px,calc(100%-24px))] flex-1 pt-6 sm:w-[min(1240px,calc(100%-48px))] sm:pt-10 lg:w-[min(1240px,calc(100%-80px))]"
      >
        <section aria-labelledby="workspace-title">
          <h1
            id="workspace-title"
            className="font-serif text-[clamp(36px,5vw,68px)] font-normal leading-[1.06] tracking-[-0.045em] text-sg-primary"
          >
            Treasury workspace
          </h1>
          <p className="mt-2.5 max-w-[60ch] text-[15px] text-sg-secondary sm:text-base">
            {live
              ? "Review agent payments, vouchers, and settled double-entry journals on Solana Devnet."
              : "Simulate agent payments, CFO voucher approvals, and balanced journals with local test balances."}
          </p>

          <div className="mt-6 grid grid-cols-1 divide-y divide-sg-divider border-y border-sg-divider bg-sg-surface sm:grid-cols-3 sm:divide-x sm:divide-y-0">
            {metricCells.map((cell) => (
              <div key={cell.code} className="px-4 py-4 sm:px-6 sm:py-5">
                <div className="flex items-center gap-2 text-[13px] text-sg-secondary">
                  <span>{cell.label}</span>
                  <span className="rounded bg-sg-elevated px-1.5 py-0.5 font-mono text-[11px] tabular-nums text-sg-primary">
                    {cell.code}
                  </span>
                </div>
                <div className="mt-1 flex items-baseline gap-1.5">
                  <strong className="font-serif text-[clamp(28px,3.2vw,44px)] font-normal leading-tight tracking-[-0.04em] tabular-nums text-sg-primary">
                    {cell.value}
                  </strong>
                  <span className="text-xs font-medium text-sg-secondary">{cell.unit}</span>
                </div>
              </div>
            ))}
          </div>
        </section>

        <div className="flex flex-wrap items-center justify-between gap-3 py-4">
          <div className="flex flex-wrap items-center gap-2 text-[13px] font-semibold">
            <span
              className={`inline-flex items-center gap-2 rounded border px-2.5 py-1 ${
                live && !connected
                  ? "border-sg-control bg-sg-elevated text-sg-secondary"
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
            <span className="text-xs font-normal text-sg-secondary">
              {s.policy.agent_id} · {s.policy.cost_center}
            </span>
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
              className="sg-btn"
              disabled={disabled}
              onClick={() => {
                report("");
                open("coa");
              }}
            >
              Chart of accounts
            </button>
            <button type="button" className="sg-btn" disabled={disabled} onClick={() => open("telegram")}>
              Telegram
            </button>
            <button type="button" className="sg-btn" disabled={disabled} onClick={() => open("faucet")}>
              Faucet
            </button>
            <button
              type="button"
              className={s.policy.is_frozen ? "sg-btn-primary" : "sg-btn-danger"}
              disabled={disabled}
              onClick={() => {
                report("");
                open("freeze");
              }}
            >
              {s.policy.is_frozen ? "Unfreeze agent" : "Freeze agent"}
            </button>
          </div>
        </div>

        {errorText && (
          <div
            role="alert"
            className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded border border-sg-hardblock bg-sg-hardblock-bg px-4 py-3 text-sm text-sg-hardblock"
          >
            <span>
              <strong className="font-semibold">Error:</strong> {errorText}
            </span>
            {live && wallet && !connected && (
              <button type="button" className="sg-btn" onClick={notify}>
                Retry
              </button>
            )}
          </div>
        )}

        {statusText && !errorText && (
          <div
            role="status"
            className="mb-4 rounded border border-sg-divider bg-sg-notice-bg px-4 py-3 text-sm text-sg-notice"
          >
            {statusText}
          </div>
        )}

        <div className="grid grid-cols-1 gap-5 md:grid-cols-12">
          <div className="min-w-0 md:col-span-5 lg:col-span-5">
            <AgentSimulator s={s} live={live} busy={disabled} submit={submit} />
          </div>
          <div className="min-w-0 md:col-span-7 lg:col-span-7">
            <FirewallFeed
              s={s}
              now={now}
              decide={decide}
              busy={disabled}
              loading={loadingLive}
              error={loadError}
              retry={notify}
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
      </main>

      <footer className="border-t border-sg-divider bg-sg-surface">
        <div className="mx-auto flex w-[min(1240px,calc(100%-24px))] flex-wrap items-center justify-between gap-2 py-4 text-xs text-sg-secondary sm:w-[min(1240px,calc(100%-48px))] lg:w-[min(1240px,calc(100%-80px))]">
          <span>SpendGuard 2-Layer Pre-Execution Firewall</span>
          <span>Two-stage accounting: 2010 off-GL commitments to balanced USDC double-entry ledger</span>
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
          isError={feedback.isError}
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
            <p role={feedback.isError ? "alert" : "status"} className="text-sm text-sg-secondary">
              {feedback.text}
            </p>
          )}
        </Modal>
      )}

      {modal === "faucet" && (
        <Modal title={live ? "Devnet faucet" : "Sandbox faucet"} close={() => open("")}>
          <p className="text-sm text-sg-secondary">
            {live
              ? "Request 1 Devnet SOL for the configured CFO wallet."
              : "Add 1 simulated SOL to the local network reserve (account 1020)."}
          </p>
          <button
            type="button"
            disabled={busy}
            className="sg-btn-primary"
            onClick={() =>
              void run(async () => {
                if (live) {
                  const data = await (await api("faucet", "POST", {})).json();
                  open("");
                  return `Airdrop submitted: ${data.signature}`;
                }
                set({ ...s, sol: (s.sol ?? 0) + 1 });
                open("");
                return "Added 1 sandbox SOL.";
              })
            }
          >
            Request 1 SOL
          </button>
          {feedback.text && (
            <p role={feedback.isError ? "alert" : "status"} className="text-sm text-sg-secondary">
              {feedback.text}
            </p>
          )}
        </Modal>
      )}
    </div>
  );
}
