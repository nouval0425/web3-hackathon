"use client";

import { Modal } from "./Modal";

type TelegramConfigModalProps = {
  live: boolean;
  configured: boolean;
  close: () => void;
};

export function TelegramConfigModal({ live, configured, close }: TelegramConfigModalProps) {
  const statusText = live
    ? configured
      ? "Configured on gateway"
      : "Missing server configuration"
    : "Disabled in local sandbox";

  return (
    <Modal title="Telegram configuration" close={close}>
      <div
        className={`rounded-xl border px-4 py-3 text-sm ${
          live && configured
            ? "border-sg-approved/40 bg-sg-approved-bg text-sg-approved"
            : "border-sg-divider bg-sg-elevated text-sg-primary"
        }`}
      >
        <span className="font-semibold">Status:</span> {statusText}.{" "}
        {live
          ? configured
            ? "CFO notification settings are present on the gateway."
            : "Telegram notifications need server configuration."
          : "Telegram delivery is disabled in the local sandbox."}
      </div>

      <dl className="m-0 space-y-3 text-sm">
        <div>
          <dt className="font-medium text-sg-primary">Webhook path</dt>
          <dd className="m-0 mt-1 rounded-lg border border-sg-divider bg-sg-forest px-3.5 py-2.5 font-mono text-xs text-[#A7DFB0]">
            <code>/api/webhooks/telegram</code>
          </dd>
        </div>

        <div>
          <dt className="font-medium text-sg-primary">Callback actions</dt>
          <dd className="m-0 mt-1 rounded-lg border border-sg-divider bg-sg-elevated px-3.5 py-2.5 text-sg-secondary">
            Inline keyboard buttons support Approve, Approve Once (GL 6199), Reject, Reject &amp; Freeze, and direct Solana Blink links.
          </dd>
        </div>

        <div>
          <dt className="font-medium text-sg-primary">Server settings</dt>
          <dd className="m-0 mt-1 rounded-lg border border-sg-divider bg-sg-elevated px-3.5 py-2.5 text-sg-secondary">
            Set <code className="font-mono text-xs text-sg-primary">TELEGRAM_BOT_TOKEN</code>,{" "}
            <code className="font-mono text-xs text-sg-primary">TELEGRAM_WEBHOOK_SECRET</code>,{" "}
            <code className="font-mono text-xs text-sg-primary">TELEGRAM_CFO_CHAT_ID</code>, and{" "}
            <code className="font-mono text-xs text-sg-primary">TELEGRAM_CFO_USER_ID</code> in the gateway environment. Register the HTTPS webhook with the matching secret header.
          </dd>
        </div>
      </dl>
    </Modal>
  );
}
