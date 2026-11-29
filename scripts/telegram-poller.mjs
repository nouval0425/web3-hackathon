import { readFile } from "node:fs/promises";

function loadDotenv(raw) {
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const idx = trimmed.indexOf("=");
    if (idx === -1) continue;
    const key = trimmed.slice(0, idx).trim();
    const val = trimmed.slice(idx + 1).trim().replace(/^['"]|['"]$/g, "");
    if (key && !process.env[key]) process.env[key] = val;
  }
}

loadDotenv(await readFile(".env", "utf8"));

const token = process.env.TELEGRAM_BOT_TOKEN?.trim();
const secret = process.env.TELEGRAM_WEBHOOK_SECRET?.trim();
const appUrl = (process.env.APP_URL || "http://localhost:3000").replace(/\/$/, "");

if (!token || !secret) {
  console.error("Set TELEGRAM_BOT_TOKEN and TELEGRAM_WEBHOOK_SECRET in .env first.");
  process.exit(1);
}

const tgBase = `https://api.telegram.org/bot${token}`;

// Clear any stale webhook and drop old queued clicks so only fresh button taps are processed.
await fetch(`${tgBase}/deleteWebhook?drop_pending_updates=true`, { method: "POST" });
console.log(`Telegram local bridge active -> forwarding button clicks to ${appUrl}/api/webhooks/telegram`);

let offset = 0;

while (true) {
  try {
    const url = `${tgBase}/getUpdates?timeout=25&offset=${offset}&allowed_updates=${encodeURIComponent(JSON.stringify(["callback_query"]))}`;
    const res = await fetch(url, { signal: AbortSignal.timeout(35000) });
    const data = await res.json();
    if (!data.ok) {
      console.error("Telegram getUpdates error:", data.description || data);
      await new Promise((r) => setTimeout(r, 3000));
      continue;
    }
    for (const update of data.result ?? []) {
      offset = update.update_id + 1;
      if (!update.callback_query) continue;
      const action = update.callback_query.data;
      console.log(`[Telegram click] ${action} from user ${update.callback_query.from?.id}`);
      const forwarded = await fetch(`${appUrl}/api/webhooks/telegram`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-telegram-bot-api-secret-token": secret,
        },
        body: JSON.stringify(update),
      });
      const body = await forwarded.text();
      console.log(` -> Gateway ${forwarded.status}: ${body}`);
    }
  } catch (err) {
    console.error("Poller error:", err instanceof Error ? err.message : err);
    await new Promise((r) => setTimeout(r, 2000));
  }
}
