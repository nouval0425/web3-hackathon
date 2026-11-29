import "server-only";

const globalForPoller = globalThis as unknown as {
  __spendguardTgPollerGeneration?: number;
};

export function ensureLocalTelegramPoller() {
  const token = process.env.TELEGRAM_BOT_TOKEN?.trim();
  const secret = process.env.TELEGRAM_WEBHOOK_SECRET?.trim();
  const chatId = process.env.TELEGRAM_CFO_CHAT_ID?.trim();
  const userId = process.env.TELEGRAM_CFO_USER_ID?.trim();
  const appUrl = (process.env.APP_URL || "http://localhost:3000").replace(/\/$/, "");
  const isLocal = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?(\/|$)/i.test(appUrl);

  if (!token || !secret || !chatId || !userId || !isLocal) return;
  if (globalForPoller.__spendguardTgPollerGeneration) return;

  const generation = Date.now();
  globalForPoller.__spendguardTgPollerGeneration = generation;
  void runPoller(token, secret, appUrl, generation);
}

async function runPoller(token: string, secret: string, appUrl: string, generation: number) {
  const tgBase = `https://api.telegram.org/bot${token}`;
  try {
    const infoRes = await fetch(`${tgBase}/getWebhookInfo`, { signal: AbortSignal.timeout(8000) });
    const info = (await infoRes.json().catch(() => null)) as { result?: { url?: string } } | null;
    if (info?.result?.url && /^https:\/\//i.test(info.result.url)) {
      console.log(
        `[SpendGuard Telegram] Production webhook active (${info.result.url}); skipping local poller.`,
      );
      return;
    }
    await fetch(`${tgBase}/deleteWebhook`, { method: "POST", signal: AbortSignal.timeout(8000) });
    console.log(`[SpendGuard Telegram] Local poller active -> ${appUrl}/api/webhooks/telegram`);
  } catch (err) {
    console.error("[SpendGuard Telegram] Failed to inspect webhook:", err);
  }

  let offset = 0;
  let initialized = false;

  while (globalForPoller.__spendguardTgPollerGeneration === generation) {
    try {
      const url = `${tgBase}/getUpdates?timeout=20&offset=${offset}&allowed_updates=${encodeURIComponent(JSON.stringify(["callback_query"]))}`;
      const res = await fetch(url, { signal: AbortSignal.timeout(30000) });
      const data = (await res.json().catch(() => null)) as {
        ok?: boolean;
        description?: string;
        result?: Array<{
          update_id: number;
          callback_query?: {
            id: string;
            data?: string;
            from?: { id: number };
            message?: { date?: number };
          };
        }>;
      } | null;

      if (!data?.ok) {
        await new Promise((r) => setTimeout(r, data?.description?.includes("Conflict") ? 5000 : 3000));
        continue;
      }

      const updates = data.result ?? [];
      if (!initialized) {
        initialized = true;
        if (updates.length > 1) {
          const latest = updates[updates.length - 1];
          offset = latest.update_id + 1;
          const msgDate = latest.callback_query?.message?.date ?? 0;
          if (latest.callback_query && Date.now() / 1000 - msgDate <= 600) {
            await dispatchUpdate(latest, secret, appUrl);
          }
          continue;
        }
      }

      for (const update of updates) {
        offset = update.update_id + 1;
        if (!update.callback_query) continue;
        await dispatchUpdate(update, secret, appUrl);
      }
    } catch {
      await new Promise((r) => setTimeout(r, 2500));
    }
  }
}

async function dispatchUpdate(
  update: { callback_query?: { data?: string; from?: { id: number } } },
  secret: string,
  appUrl: string,
) {
  const action = update.callback_query?.data ?? "unknown";
  console.log(`[SpendGuard Telegram] Button click: ${action}`);
  try {
    // Forward over HTTP to APP_URL so Next.js dev HMR always invokes the latest route handler.
    const response = await fetch(`${appUrl}/api/webhooks/telegram`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-telegram-bot-api-secret-token": secret,
      },
      body: JSON.stringify(update),
      signal: AbortSignal.timeout(30000),
    });
    const text = await response.text().catch(() => "");
    console.log(`[SpendGuard Telegram] ${action} -> HTTP ${response.status} ${text}`);
  } catch (err) {
    console.error(`[SpendGuard Telegram] Error handling ${action}:`, err);
  }
}
