import { z } from "zod";
import { actionHeaders, actionUrl, verifyVoucherLink } from "@/lib/server/actions";
import { configured, HttpError, parse, route } from "@/lib/server/http";
import { assertPending, decideSpend, expireVoucher, getVoucher, isPreparedLive } from "@/lib/server/spending";
import { walletAddress } from "@/lib/server/solana";

type Context = { params: { tx_id: string } };
const body = z.object({ account: z.string() });
const decisions = z.enum(["APPROVE", "APPROVE_ONCE", "REJECT_AND_FREEZE"]);

export function OPTIONS() {
  return new Response(null, { status: 204, headers: actionHeaders });
}

export async function GET(request: Request, { params }: Context) {
  return route(async () => {
    const id = params.tx_id;
    verifyVoucherLink(request, id);
    const voucher = await getVoucher(id);
    await expireVoucher(id);
    assertPending(voucher);
    const remaining = Math.max(0, Math.ceil((new Date(voucher.expires_at!).valueOf() - Date.now()) / 1000));
    const options = [
      [voucher.block_reason_code === "UNWHITELISTED_VENDOR" ? "Approve once (6199)" : "Approve",
        voucher.block_reason_code === "UNWHITELISTED_VENDOR" ? "APPROVE_ONCE" : "APPROVE"],
      ["Reject & freeze", "REJECT_AND_FREEZE"],
    ];
    if (voucher.block_reason_code !== "UNWHITELISTED_VENDOR") options.splice(1, 0, ["Approve once (6199)", "APPROVE_ONCE"]);
    return Response.json({
      type: "action",
      title: `Review ${Number(voucher.amount_usdc).toFixed(2)} USDC payment`,
      description: `${voucher.vendor_name}\n${voucher.block_reason_code}\n${remaining} seconds remaining`,
      icon: configured("SPENDGUARD_ACTION_ICON_URL"),
      label: "Review voucher",
      links: { actions: options.map(([label, decision]) => {
        const url = actionUrl(id);
        url.searchParams.set("decision", decision);
        return { type: "transaction", label, href: url.href };
      }) },
    }, { headers: actionHeaders });
  }, actionHeaders);
}

export async function POST(request: Request, { params }: Context) {
  return route(async () => {
    const id = params.tx_id;
    verifyVoucherLink(request, id);
    const { account } = await parse(request, body);
    const authority = walletAddress(configured("CFO_WALLET_PUBKEY"));
    if (walletAddress(account) !== authority) throw new HttpError(403, "Use the configured CFO wallet");
    const selected = decisions.safeParse(new URL(request.url).searchParams.get("decision"));
    if (!selected.success) throw new HttpError(400, "Select a voucher decision");
    const { dispatch } = await decideSpend({ tx_id: id, decision: selected.data }, authority, "BLINK");
    if (!dispatch || !await isPreparedLive(dispatch)) throw new HttpError(410, "Wallet transaction has expired");
    return Response.json({
      type: "transaction",
      transaction: dispatch.signed_wire,
      message: selected.data === "REJECT_AND_FREEZE" ? "Freeze agent and reject voucher" : "Authorize guarded payment",
      links: { next: { type: "post", href: actionUrl(id, "confirm").href } },
    }, { headers: actionHeaders });
  }, actionHeaders);
}
