import { z } from "zod";
import { actionHeaders, verifyVoucherLink } from "@/lib/server/actions";
import { configured, HttpError, parse, route } from "@/lib/server/http";
import { settleBlink } from "@/lib/server/spending";
import { walletAddress } from "@/lib/server/solana";

const body = z.object({ account: z.string(), signature: z.string() });

export function OPTIONS() {
  return new Response(null, { status: 204, headers: actionHeaders });
}

export async function POST(request: Request, { params }: { params: { tx_id: string } }) {
  return route(async () => {
    verifyVoucherLink(request, params.tx_id);
    const { account, signature } = await parse(request, body);
    if (walletAddress(account) !== walletAddress(configured("CFO_WALLET_PUBKEY"))) {
      throw new HttpError(403, "Use the configured CFO wallet");
    }
    const voucher = await settleBlink(params.tx_id, signature);
    if (voucher.status !== "APPROVED" && voucher.status !== "REJECTED") {
      throw new HttpError(409, "Confirmation is still pending. Retry with the same signature.");
    }
    const rejected = voucher.status === "REJECTED";
    return Response.json({
      type: "completed",
      title: rejected ? "Voucher rejected and agent frozen" : "Payment settled",
      description: rejected ? "The agent is frozen." : `Journal ${voucher.journal_id}`,
      label: rejected ? "Rejected" : "Settled",
      icon: configured("SPENDGUARD_ACTION_ICON_URL"),
    }, { headers: actionHeaders });
  }, actionHeaders);
}
