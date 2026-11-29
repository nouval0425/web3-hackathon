"use client";

import type { Account } from "@/lib/workspace";
import { Modal } from "./Modal";

type CoaModalProps = {
  accounts: Account[];
  loading: boolean;
  close: () => void;
  save: (account: Account) => Promise<boolean>;
  remove: (code: string) => void;
  busy: boolean;
  message: string;
  isError: boolean;
};

export function CoaModal({
  accounts,
  loading,
  close,
  save,
  remove,
  busy,
  message,
  isError,
}: CoaModalProps) {
  return (
    <Modal title="Chart of accounts" close={close}>
      <p className="m-0 text-sm text-sg-secondary">
        Master corporate accounts for Solana treasury balances, off-GL clearing commitments (2010), and agent expense routing (6xxx).
      </p>

      <form
        className="grid grid-cols-1 gap-3 rounded-xl border border-sg-divider bg-sg-elevated p-4 sm:grid-cols-12"
        onSubmit={async (event) => {
          event.preventDefault();
          const form = event.currentTarget;
          const data = new FormData(form);
          const created = await save({
            gl_code: String(data.get("code") ?? "").trim(),
            account_name: String(data.get("name") ?? "").trim(),
            cost_center: String(data.get("center") ?? "").trim(),
            account_type: "EXPENSE",
            is_system_default: false,
          });
          if (created) {
            form.reset();
          }
        }}
      >
        <div className="sm:col-span-3">
          <label htmlFor="coa-gl-code" className="mb-1 block text-xs font-medium text-sg-primary">
            GL code
          </label>
          <input
            id="coa-gl-code"
            name="code"
            pattern="6[0-9]{3}"
            title="Enter a 4-digit expense code starting with 6, such as 6160"
            required
            placeholder="6160"
            className="sg-input font-mono tabular-nums"
          />
        </div>

        <div className="sm:col-span-5">
          <label htmlFor="coa-account-name" className="mb-1 block text-xs font-medium text-sg-primary">
            Account name
          </label>
          <input
            id="coa-account-name"
            name="name"
            required
            maxLength={120}
            placeholder="Security auditing services"
            className="sg-input"
          />
        </div>

        <div className="sm:col-span-4">
          <label htmlFor="coa-cost-center" className="mb-1 block text-xs font-medium text-sg-primary">
            Cost center
          </label>
          <input
            id="coa-cost-center"
            name="center"
            required
            pattern="CC-[A-Z0-9\-]{1,13}"
            title="Use uppercase CC- prefix, such as CC-SEC"
            placeholder="CC-SEC"
            className="sg-input font-mono tabular-nums"
          />
        </div>

        <div className="sm:col-span-12">
          <button type="submit" className="sg-btn-primary" disabled={busy}>
            Add account
          </button>
        </div>
      </form>

      {message && (
        <p
          role={isError ? "alert" : "status"}
          className={`rounded-xl border px-3.5 py-2.5 text-sm ${
            isError
              ? "border-sg-hardblock bg-sg-hardblock-bg text-sg-hardblock"
              : "border-sg-approved/40 bg-sg-notice-bg text-sg-notice"
          }`}
        >
          {message}
        </p>
      )}

      {loading ? (
        <p className="rounded-xl border border-sg-divider bg-sg-elevated px-4 py-6 text-center text-sm text-sg-secondary">
          Loading Master Chart of Accounts...
        </p>
      ) : accounts.length === 0 ? (
        <p className="rounded-xl border border-sg-divider bg-sg-elevated px-4 py-6 text-center text-sm text-sg-secondary">
          No chart of accounts loaded yet. Connect your CFO wallet or add a 6xxx expense account above.
        </p>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-sg-control/60 bg-sg-surface">
          <table className="w-full border-collapse text-left text-[13px]">
            <thead>
              <tr className="bg-sg-elevated text-sg-secondary">
                <th scope="col" className="border-b border-sg-divider px-3.5 py-2.5 text-xs font-medium">
                  Code
                </th>
                <th scope="col" className="border-b border-sg-divider px-3.5 py-2.5 text-xs font-medium">
                  Account
                </th>
                <th scope="col" className="border-b border-sg-divider px-3.5 py-2.5 text-xs font-medium">
                  Type
                </th>
                <th scope="col" className="border-b border-sg-divider px-3.5 py-2.5 text-xs font-medium">
                  Cost center
                </th>
                <th scope="col" className="border-b border-sg-divider px-3.5 py-2.5 text-xs font-medium">
                  Action
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-sg-divider">
              {accounts.map((account) => (
                <tr key={account.gl_code}>
                  <td className="px-3.5 py-2.5 font-mono font-medium tabular-nums text-sg-primary">
                    {account.gl_code}
                  </td>
                  <td className="px-3.5 py-2.5 font-medium text-sg-primary">{account.account_name}</td>
                  <td className="px-3.5 py-2.5 font-mono text-xs text-sg-secondary">
                    {account.account_type}
                  </td>
                  <td className="px-3.5 py-2.5 font-mono text-xs tabular-nums text-sg-secondary">
                    {account.cost_center}
                  </td>
                  <td className="px-3.5 py-2.5">
                    {account.is_system_default ? (
                      <span className="inline-flex rounded-md border border-sg-divider bg-sg-elevated px-2 py-1 text-xs text-sg-secondary">
                        System default
                      </span>
                    ) : (
                      <button
                        type="button"
                        className="sg-btn-danger"
                        disabled={busy}
                        onClick={() => remove(account.gl_code)}
                      >
                        Delete {account.gl_code}
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Modal>
  );
}
