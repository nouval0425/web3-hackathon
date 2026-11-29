import { randomUUID } from "node:crypto";
import { blinkUrl } from "@/lib/server/actions";
import { HttpError, parse, requireRole, route } from "@/lib/server/http";
import { executeSchema, executeSpend, getVoucher, txIdSchema } from "@/lib/server/spending";
import { notifyHardBlock, notifyVoucher } from "@/lib/server/telegram";

export async function POST(request: Request) {
  return route(async () => {
    requireRole(request, "agent");
    const input = await parse(request, executeSchema);
    const id = request.headers.get("idempotency-key") ?? randomUUID();
    if (!txIdSchema.safeParse(id).success) throw new HttpError(400, "Idempotency-Key must be a UUID");
    const result = await executeSpend(input, id);
    if (result.body.status === "SOFT_BLOCK") {
      result.body.blink_url = blinkUrl(id);
      if (result.body.ttl_seconds) {
        const voucher = await getVoucher(id);
        result.body.telegram_notified = await notifyVoucher(voucher).then(() => true, () => false);
      }
    } else if (result.body.status === "HARD_BLOCK") {
      const voucher = await getVoucher(id);
      const freezeSig =
        typeof result.body.freeze_tx_signature === "string" ? result.body.freeze_tx_signature : null;
      result.body.telegram_notified = await notifyHardBlock(voucher, freezeSig).then(
        () => true,
        () => false,
      );
    }
    return Response.json(result.body, { status: result.status });
  });
}
