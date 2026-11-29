import { createClient } from "@supabase/supabase-js";
import { PublicKey } from "@solana/web3.js";
import { db } from "@/lib/server/db";
import { configured, HttpError, route } from "@/lib/server/http";
import { devnet } from "@/lib/server/solana";
import { POST as execute } from "@/app/api/v1/firewall/execute/route";
import { POST as decide, GET as reconcile } from "@/app/api/v1/firewall/decision/route";
import { POST as freeze } from "@/app/api/v1/agent/freeze/route";
import { POST as faucet } from "@/app/api/v1/faucet/route";
import { POST as add, DELETE as remove } from "@/app/api/v1/coa/route";
import { GET as download } from "@/app/api/v1/ledger/export/route";
import { blinkUrl } from "@/lib/server/actions";
import { provision } from "@/lib/server/provision";
import { reconcilePendingDispatches } from "@/lib/server/spending";
import { ensureLocalTelegramPoller } from "@/lib/server/telegram-poller";
import { unfreeze } from "@/lib/server/unfreeze";
import { normalizeGlCodes } from "@/lib/workspace";
export const dynamic = "force-dynamic";

async function authorize(request: Request) {
  const bearer = request.headers.get("authorization");
  if (!bearer?.startsWith("Bearer ")) throw new HttpError(401, "Sign in with your CFO wallet.");
  const client = createClient(configured("NEXT_PUBLIC_SUPABASE_URL"), configured("NEXT_PUBLIC_SUPABASE_ANON_KEY"), {auth:{persistSession:false}});
  const {data, error} = await client.auth.getUser(bearer.slice(7));
  if (error || !data.user) throw new HttpError(401, "Wallet session expired.");
  const [member] = await db()`select 1 from public.dashboard_readers where user_id = ${data.user.id}`;
  if (!member || !data.user.identities?.some(i => i.provider === "web3")) throw new HttpError(403, "This wallet is not enrolled as a CFO.");
}
async function snapshot() {
  ensureLocalTelegramPoller();
  const sql = db();
  const agentId = configured("SPENDGUARD_AGENT_ID");
  await reconcilePendingDispatches(agentId).catch(() => undefined);
  const [row] = await sql<{
    policy: Record<string, unknown> | null;
    accounts: unknown[];
    vendors: unknown[];
    txs: Array<Record<string, unknown>>;
    entries: unknown[];
    pending: string | number;
    velocity: string | number;
  }[]>`
    select
      (select row_to_json(p) from public.agent_policies p where p.agent_id = ${agentId}) as policy,
      coalesce((select json_agg(a order by a.gl_code) from public.chart_of_accounts a), '[]'::json) as accounts,
      coalesce((select json_agg(v order by v.vendor_name) from public.vendor_whitelist v where v.is_whitelisted), '[]'::json) as vendors,
      coalesce((select json_agg(t) from (select * from public.transactions_ledger where agent_id = ${agentId} order by created_at desc limit 100) t), '[]'::json) as txs,
      coalesce((select json_agg(g) from (select * from public.general_ledger order by timestamp desc, journal_id, entry_side limit 200) g), '[]'::json) as entries,
      coalesce((select sum(amount_usdc) from public.transactions_ledger where agent_id = ${agentId} and status = 'SOFT_BLOCK' and expires_at > now()), 0) as pending,
      (select count(*) from public.transactions_ledger where agent_id = ${agentId} and created_at >= now() - interval '60 seconds') as velocity
  `;
  if (!row?.policy) throw new HttpError(503, "Provision the agent policy first.");
  const asJson = <T,>(v: unknown): T => (typeof v === "string" ? (JSON.parse(v) as T) : (v as T));
  const policy = asJson<Record<string, unknown>>(row.policy);
  const accounts = asJson<unknown[]>(row.accounts) ?? [];
  const vendors = asJson<unknown[]>(row.vendors) ?? [];
  const txs = asJson<Array<Record<string, unknown>>>(row.txs) ?? [];
  const entries = asJson<unknown[]>(row.entries) ?? [];
  const balances = await devnet().then(async rpc => {
    const authority = new PublicKey(configured("CFO_WALLET_PUBKEY"));
    const [vault] = PublicKey.findProgramAddressSync([Buffer.from("treasury_vault"),authority.toBuffer()],new PublicKey(configured("SPENDGUARD_PROGRAM_ID")));
    const [token, sol] = await Promise.all([rpc.getTokenAccountBalance(new PublicKey(configured("TREASURY_USDC_TOKEN_ACCOUNT"))),rpc.getBalance(vault)]);
    return {usdc:Number(token.value.uiAmountString),sol:sol/1e9};
  }).catch(()=>({usdc:null,sol:null}));
  return Response.json({
    policy: { ...policy, allowed_gl_codes: normalizeGlCodes(policy.allowed_gl_codes) },
    accounts,
    vendors,
    txs: txs.map((t) => ({ ...t, blink: t.status === "SOFT_BLOCK" ? blinkUrl(String(t.tx_id)) : null })),
    entries,
    ...balances,
    pending: Number(row.pending),
    velocity: Number(row.velocity),
    telegram: Boolean(process.env.TELEGRAM_BOT_TOKEN && process.env.TELEGRAM_CFO_CHAT_ID && process.env.TELEGRAM_WEBHOOK_SECRET && process.env.TELEGRAM_CFO_USER_ID),
  });
}
async function handle(request: Request,{params}:{params:{operation:string}}) {
  return route(async()=>{
    await authorize(request);
    const name = params.operation;
    if(name==="snapshot" && request.method==="GET") return snapshot();
    if(name==="provision" && request.method==="POST") return provision(request);
    if(name==="unfreeze" && request.method==="POST") return unfreeze(request);
    const endpoints: Record<string, (r:Request)=>Promise<Response>> = {"POST:execute":execute,"POST:decision":decide,"GET:decision":reconcile,"POST:freeze":freeze,"POST:faucet":faucet,"POST:coa":add,"DELETE:coa":remove,"GET:export":download};
    const handler = endpoints[request.method+":"+name];
    if (!handler) throw new HttpError(404,"Unknown operation");
    const headers = new Headers({"content-type":"application/json",authorization:"Bearer "+configured(name==="execute"?"SPENDGUARD_AGENT_TOKEN":"SPENDGUARD_CFO_TOKEN")});
    const key=request.headers.get("idempotency-key");
    if(key) headers.set("idempotency-key",key);
    let body=request.method==="POST"?await request.text():undefined;
    if(name==="faucet") body=JSON.stringify({address:configured("CFO_WALLET_PUBKEY"),sol:1});
    return handler(new Request(request.url,{method:request.method,headers,body}));
  });
}
export { handle as GET, handle as POST, handle as DELETE };
