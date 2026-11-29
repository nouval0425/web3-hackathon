import "server-only";
import { createHmac } from "node:crypto";
import { configured, equalSecret, HttpError } from "./http";

export const actionHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET,POST,PUT,OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, Content-Encoding, Accept-Encoding",
  "X-Blockchain-Ids": "solana:EtWTRABZaYq6iMfeYKouRu166VU2xqa1",
  "X-Action-Version": "2.4",
  "Cache-Control": "no-store",
};

export function actionUrl(id: string, route: "approve" | "confirm" | "unfreeze" = "approve") {
  const url = new URL(`/api/actions/${route}/${id}`, configured("APP_URL"));
  url.searchParams.set("voucher", voucherToken(id));
  return url;
}

export function blinkUrl(id: string) {
  const url = new URL("https://dial.to/");
  url.searchParams.set("action", `solana-action:${actionUrl(id).href}`);
  return url.href;
}

export function unfreezeBlinkUrl(agentId: string) {
  const url = new URL("https://dial.to/");
  url.searchParams.set("action", `solana-action:${actionUrl(agentId, "unfreeze").href}`);
  return url.href;
}

export function verifyVoucherLink(request: Request, id: string) {
  const token = new URL(request.url).searchParams.get("voucher") ?? "";
  if (!equalSecret(token, voucherToken(id))) throw new HttpError(404, "Voucher link not found");
}

function voucherToken(id: string) {
  return createHmac("sha256", configured("SPENDGUARD_BLINK_TOKEN")).update(id).digest("base64url");
}
