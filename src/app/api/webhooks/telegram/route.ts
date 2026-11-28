import { z } from "zod";
import { configured, equalSecret, HttpError, parse, route } from "@/lib/server/http";
import { decisionSchema, decideSpend } from "@/lib/server/spending";
import { telegram } from "@/lib/server/telegram";

const payload = z.object({
  callback_query: z.object({
    id: z.string(),
    from: z.object({ id: z.number().int() }),
    data: z.string(),
    message: z.object({ message_id: z.number().int(), chat: z.object({ id: z.number().int() }) }),
  }).optional(),
});

const decisions = {
  approve: "APPROVE",
  once: "APPROVE_ONCE",
  reject: "REJECT",
  freeze: "REJECT_AND_FREEZE",
} as const;

export async function POST(request: Request) {
  return route(async () => {
    const received = request.headers.get("x-telegram-bot-api-secret-token") ?? "";
    if (!equalSecret(received, configured("TELEGRAM_WEBHOOK_SECRET"))) throw new HttpError(401, "Invalid webhook secret");
    const { callback_query: callback } = await parse(request, payload);
    if (!callback) return Response.json({ ok: true });
    const chat = callback.message.chat.id;
    if (String(chat) !== configured("TELEGRAM_CFO_CHAT_ID") || String(callback.from.id) !== configured("TELEGRAM_CFO_USER_ID")) {
      throw new HttpError(403, "Telegram sender is outside the CFO account");
    }
    const [tag, action, id, extra] = callback.data.split(":");
    if (tag !== "sg" || extra !== undefined || !Object.hasOwn(decisions, action)) throw new HttpError(400, "Unknown voucher action");
    const parsed = decisionSchema.safeParse({ tx_id: id, decision: decisions[action as keyof typeof decisions] });
    if (!parsed.success) throw new HttpError(400, "Invalid voucher action");
    const answer = (text: string) => telegram("answerCallbackQuery", {
      callback_query_id: callback.id, text, show_alert: false,
    }).catch(() => undefined);
    try {
      const { voucher, freeze } = await decideSpend(parsed.data, `telegram:${callback.from.id}`);
      if (voucher.status === "APPROVED" || voucher.status === "REJECTED") {
        const fee = freeze && (freeze.freeze_tx_signature ? "\nFreeze submitted to Devnet." : "\nDevnet freeze pending.");
        await telegram("editMessageText", {
          chat_id: chat, message_id: callback.message.message_id,
          text: [
            `${voucher.status} · ${voucher.vendor_name} · ${Number(voucher.amount_usdc).toFixed(2)} USDC`,
            voucher.journal_id, voucher.solscan_url, fee,
          ].filter(Boolean).join("\n"),
        }).catch(() => undefined);
      }
      await answer(voucher.status === "SOFT_BLOCK" ? "Awaiting confirmation. Tap again to refresh." : voucher.status);
    } catch (error) {
      if (!(error instanceof HttpError) || error.status >= 500) throw error;
      await answer(error.message);
    }
    return Response.json({ ok: true });
  });
}
