import "server-only";
import { blinkUrl, unfreezeBlinkUrl } from "./actions";
import { configured, HttpError } from "./http";
import { ensureLocalTelegramPoller } from "./telegram-poller";
import type { TransactionLedgerRow } from "../types";

export async function telegram(method: "sendMessage" | "answerCallbackQuery" | "editMessageText", body: object) {
  const response = await fetch(`https://api.telegram.org/bot${configured("TELEGRAM_BOT_TOKEN")}/${method}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(5000),
  }).catch(() => { throw new HttpError(502, "Telegram is unavailable"); });
  if (!response.ok) throw new HttpError(502, "Telegram rejected the request");
}

export async function notifyVoucher(voucher: TransactionLedgerRow) {
  ensureLocalTelegramPoller();
  const id = voucher.tx_id;
  await telegram("sendMessage", {
    chat_id: configured("TELEGRAM_CFO_CHAT_ID"),
    text: `${voucher.vendor_name} · ${Number(voucher.amount_usdc).toFixed(2)} USDC\n${voucher.block_reason_code}\nExpires ${new Date(voucher.expires_at!).toISOString()}`,
    reply_markup: { inline_keyboard: [
      [
        { text: "Approve", callback_data: `sg:approve:${id}` },
        { text: "Approve once (6199)", callback_data: `sg:once:${id}` },
      ],
      [
        { text: "Reject", callback_data: `sg:reject:${id}` },
        { text: "Reject & freeze", callback_data: `sg:freeze:${id}` },
      ],
      [{ text: "Open Solana Blink", url: blinkUrl(id) }],
    ] },
  });
}

export async function notifyHardBlock(
  voucher: TransactionLedgerRow,
  freezeTxSignature?: string | null,
) {
  ensureLocalTelegramPoller();
  const lines = [
    `HARD BLOCK · KILL-SWITCH ACTIVATED`,
    `Agent: ${voucher.agent_id}`,
    `Attempt: ${voucher.vendor_name} · ${Number(voucher.amount_usdc).toFixed(2)} USDC (GL ${voucher.debit_gl_code})`,
    `Reason: ${voucher.block_reason_code ?? "HARD_BLOCK"}`,
    `Status: Agent frozen on Solana Devnet`,
  ];
  if (freezeTxSignature) {
    lines.push(`Freeze tx: https://solscan.io/tx/${freezeTxSignature}?cluster=devnet`);
  }
  await telegram("sendMessage", {
    chat_id: configured("TELEGRAM_CFO_CHAT_ID"),
    text: lines.join("\n"),
    reply_markup: {
      inline_keyboard: [
        [{ text: "Unfreeze via Solana Blink (CFO)", url: unfreezeBlinkUrl(voucher.agent_id) }],
        [{ text: "Unfreeze / Sync Status", callback_data: `sg:unfreeze:${voucher.tx_id}` }],
      ],
    },
  });
}
