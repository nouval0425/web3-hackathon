import { PublicKey } from "@solana/web3.js";
import { z } from "zod";
import { db } from "@/lib/server/db";
import { configured, equalSecret, HttpError, parse, route } from "@/lib/server/http";
import { devnet } from "@/lib/server/solana";
import { decisionSchema, decideSpend } from "@/lib/server/spending";
import { telegram } from "@/lib/server/telegram";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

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

function decodeOnChainFrozen(data: Buffer): boolean | null {
  try {
    let offset = 8 + 32; // discriminator + treasury_vault
    const agentLen = data.readUInt32LE(offset);
    offset += 4 + agentLen + 32; // agent_id + session_signer
    const ccLen = data.readUInt32LE(offset);
    offset += 4 + ccLen + 8 + 8 + 8 + 8; // cost_center + hard_cap + daily_cap + daily_spent + last_reset_day
    return offset < data.length ? data[offset] !== 0 : null;
  } catch {
    return null;
  }
}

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
    const answer = (text: string, showAlert = false) => telegram("answerCallbackQuery", {
      callback_query_id: callback.id, text, show_alert: showAlert,
    }).catch(() => undefined);

    if (tag === "sg" && action === "unfreeze" && extra === undefined) {
      const agentId = configured("SPENDGUARD_AGENT_ID");
      const programId = new PublicKey(configured("SPENDGUARD_PROGRAM_ID"));
      const authority = new PublicKey(configured("CFO_WALLET_PUBKEY"));
      const [vault] = PublicKey.findProgramAddressSync([Buffer.from("treasury_vault"), authority.toBuffer()], programId);
      const [policyPda] = PublicKey.findProgramAddressSync(
        [Buffer.from("agent_policy"), vault.toBuffer(), Buffer.from(agentId)],
        programId,
      );
      const rpc = await devnet();
      const accountInfo = await rpc.getAccountInfo(policyPda, "confirmed").catch(() => null);
      const onChainFrozen = accountInfo ? decodeOnChainFrozen(Buffer.from(accountInfo.data)) : null;

      if (onChainFrozen === false) {
        await db()`
          update public.agent_policies
          set is_frozen = false, freeze_reason = null, frozen_at = null, updated_at = now()
          where agent_id = ${agentId}
        `;
        await telegram("editMessageText", {
          chat_id: chat,
          message_id: callback.message.message_id,
          text: `AGENT UNFROZEN · ACTIVE\nAgent: ${agentId}\nStatus: Kill-switch cleared on Solana Devnet.`,
        }).catch(() => undefined);
        await answer("Agent is now active on Devnet and synced.");
      } else {
        const appUrl = (process.env.APP_URL || "http://localhost:3000").replace(/\/$/, "");
        await answer(
          `On-chain unfreeze requires your CFO Phantom wallet signature. Open ${appUrl}/workspace and click 'Unfreeze agent' (or tap 'Unfreeze via Solana Blink').`,
          true,
        );
      }
      return Response.json({ ok: true });
    }

    if (tag !== "sg" || extra !== undefined || !Object.hasOwn(decisions, action)) throw new HttpError(400, "Unknown voucher action");
    const parsed = decisionSchema.safeParse({ tx_id: id, decision: decisions[action as keyof typeof decisions] });
    if (!parsed.success) throw new HttpError(400, "Invalid voucher action");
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
      if (!(error instanceof HttpError) || error.status >= 500) {
        console.error("[SpendGuard Telegram webhook error]", error);
        await answer("Approval failed on server. Check terminal logs.", true);
        throw error;
      }
      await answer(error.message, true);
    }
    return Response.json({ ok: true });
  });
}
