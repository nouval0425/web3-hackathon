import { HttpError, parse, requireRole, route } from "@/lib/server/http";
import { decisionSchema, decideSpend, expireVoucher, getDispatch, getVoucher, publicVoucher, reconcile, txIdSchema } from "@/lib/server/spending";

export async function POST(request: Request) {
  return route(async () => {
    requireRole(request, "cfo");
    const input = await parse(request, decisionSchema);
    const result = await decideSpend(input, "cfo-api");
    const response = publicVoucher(result.voucher);
    return Response.json({ ...response.body, ...result.freeze }, { status: response.status });
  });
}

export async function GET(request: Request) {
  return route(async () => {
    requireRole(request, "cfo");
    const id = new URL(request.url).searchParams.get("tx_id");
    if (!id || !txIdSchema.safeParse(id).success) throw new HttpError(400, "Invalid voucher ID");
    await expireVoucher(id);
    const [voucher, dispatch] = await Promise.all([getVoucher(id), getDispatch(id)]);
    const canReconcile = dispatch?.mode === "SERVER" && (voucher.status === "SIMULATING" || voucher.status === "SOFT_BLOCK");
    const result = publicVoucher(canReconcile ? await reconcile(voucher, dispatch) : voucher);
    return Response.json(result.body, { status: result.status, headers: { "Cache-Control": "no-store" } });
  });
}
