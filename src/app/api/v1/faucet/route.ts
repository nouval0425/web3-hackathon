import { z } from "zod";
import { PublicKey } from "@solana/web3.js";
import { configured, HttpError, parse, requireRole, route } from "@/lib/server/http";
import { devnet, walletAddress } from "@/lib/server/solana";

const payload = z.object({ address: z.string(), sol: z.number().positive().max(1).optional() });

export async function POST(request: Request) {
  return route(async () => {
    requireRole(request, "cfo");
    const body = await parse(request, payload);
    const address = walletAddress(body.address);
    const allowed = [configured("CFO_WALLET_PUBKEY"), process.env.FIREWALL_COSIGNER_PUBKEY, process.env.AGENT_SESSION_PUBKEY];
    if (!allowed.includes(address)) throw new HttpError(403, "Address is outside the configured Devnet wallets");
    const lamports = Math.round((body.sol ?? 1) * 1_000_000_000);
    if (lamports < 1) throw new HttpError(400, "Amount is below one lamport");
    const rpc = await devnet();
    const signature = await rpc.requestAirdrop(new PublicKey(address), lamports).catch(() => {
      throw new HttpError(502, "Devnet faucet rejected the request");
    });
    return Response.json({ signature, cluster: "devnet", lamports }, { status: 202 });
  });
}
