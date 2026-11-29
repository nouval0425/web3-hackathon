import { createHash } from "node:crypto";
import { PublicKey, Transaction, TransactionInstruction } from "@solana/web3.js";
import { z } from "zod";
import { actionHeaders, actionUrl, verifyVoucherLink } from "@/lib/server/actions";
import { db } from "@/lib/server/db";
import { configured, HttpError, parse, route } from "@/lib/server/http";
import { devnet, walletAddress } from "@/lib/server/solana";

type Context = { params: { agent_id: string } };
const signBody = z.object({ account: z.string() });
const confirmBody = z.object({ signature: z.string().min(64).max(88) });

export function OPTIONS() {
  return new Response(null, { status: 204, headers: actionHeaders });
}

export async function GET(request: Request, { params }: Context) {
  return route(async () => {
    const agentId = params.agent_id;
    verifyVoucherLink(request, agentId);
    const [policy] = await db()`
      select agent_id, is_frozen, freeze_reason
      from public.agent_policies
      where agent_id = ${agentId}
    `;
    if (!policy) throw new HttpError(404, "Agent not found");
    const href = actionUrl(agentId, "unfreeze").href;
    return Response.json(
      {
        type: "action",
        title: policy.is_frozen ? `Unfreeze ${agentId}` : `${agentId} is already active`,
        description: policy.is_frozen
          ? `Freeze reason: ${policy.freeze_reason ?? "HARD_BLOCK"}. Sign with your CFO authority wallet to lift the on-chain kill-switch on Solana Devnet.`
          : "This agent is currently active and does not require unfreezing.",
        icon: configured("SPENDGUARD_ACTION_ICON_URL"),
        label: "Unfreeze Agent (CFO Sign)",
        disabled: !policy.is_frozen,
        links: {
          actions: [{ type: "transaction", label: "Unfreeze Agent (CFO Sign)", href }],
        },
      },
      { headers: actionHeaders },
    );
  }, actionHeaders);
}

export async function POST(request: Request, { params }: Context) {
  return route(async () => {
    const agentId = params.agent_id;
    verifyVoucherLink(request, agentId);
    const url = new URL(request.url);

    if (url.searchParams.get("step") === "confirm") {
      const { signature } = await parse(request, confirmBody);
      const rpc = await devnet();
      const confirmed = await rpc.getTransaction(signature, {
        commitment: "confirmed",
        maxSupportedTransactionVersion: 0,
      });
      if (!confirmed?.meta || confirmed.meta.err) {
        throw new HttpError(409, "Unfreeze transaction is not confirmed on Devnet yet.");
      }
      await db()`
        update public.agent_policies
        set is_frozen = false, freeze_reason = null, frozen_at = null, updated_at = now()
        where agent_id = ${agentId}
      `;
      return Response.json(
        {
          type: "completed",
          title: `${agentId} unfrozen`,
          description: `On-chain kill-switch cleared on Solana Devnet. Signature: ${signature}`,
          icon: configured("SPENDGUARD_ACTION_ICON_URL"),
          label: "Agent Active",
        },
        { headers: actionHeaders },
      );
    }

    const { account } = await parse(request, signBody);
    const authority = new PublicKey(configured("CFO_WALLET_PUBKEY"));
    if (walletAddress(account) !== authority.toBase58()) {
      throw new HttpError(403, "Use the configured CFO authority wallet to unfreeze.");
    }
    const [state] = await db()`
      select frozen_at from public.agent_policies where agent_id = ${agentId} and is_frozen
    `;
    if (!state) throw new HttpError(409, "Agent is already active.");

    const programId = new PublicKey(configured("SPENDGUARD_PROGRAM_ID"));
    const [vault] = PublicKey.findProgramAddressSync(
      [Buffer.from("treasury_vault"), authority.toBuffer()],
      programId,
    );
    const [policy] = PublicKey.findProgramAddressSync(
      [Buffer.from("agent_policy"), vault.toBuffer(), Buffer.from(agentId)],
      programId,
    );
    const rpc = await devnet();
    const head = await rpc.getLatestBlockhash("confirmed");
    const epoch = state.frozen_at ? new Date(state.frozen_at).toISOString() : new Date().toISOString();

    const tx = new Transaction({ feePayer: authority, recentBlockhash: head.blockhash }).add(
      new TransactionInstruction({
        programId: new PublicKey("MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr"),
        keys: [],
        data: Buffer.from(`Unfreeze ${agentId} ${epoch}`),
      }),
      new TransactionInstruction({
        programId,
        keys: [
          { pubkey: authority, isSigner: true, isWritable: false },
          { pubkey: vault, isSigner: false, isWritable: false },
          { pubkey: policy, isSigner: false, isWritable: true },
        ],
        data: createHash("sha256").update("global:unfreeze_agent").digest().subarray(0, 8),
      }),
    );

    const nextUrl = actionUrl(agentId, "unfreeze");
    nextUrl.searchParams.set("step", "confirm");

    return Response.json(
      {
        type: "transaction",
        transaction: tx.serialize({ requireAllSignatures: false }).toString("base64"),
        message: `Unfreeze ${agentId} on Solana Devnet`,
        links: { next: { type: "post", href: nextUrl.href } },
      },
      { headers: actionHeaders },
    );
  }, actionHeaders);
}
