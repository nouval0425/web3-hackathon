import type { AccountType, FirewallStatus, GeneralLedgerRow } from "./types";

export type Account = {gl_code:string;account_name:string;account_type:AccountType;cost_center:string;is_system_default:boolean};
export type Vendor = {vendor_name:string;vendor_address:string;default_gl_code:string};
export type Voucher = {tx_id:string;vendor_name:string;vendor_address:string;amount_usdc:number;status:FirewallStatus;block_reason_code:string|null;
  created_at:string;expires_at:string|null;debit_gl_code:string;cost_center:string;memo_hash:string;memo_payload:Record<string,unknown>;
  velocity_count_60s:number;simulated_balance_diff_usdc:number;blink?:string|null};
export type Snapshot = {policy:{agent_id:string;is_frozen:boolean;cost_center:string;allowed_gl_codes:string[]};accounts:Account[];vendors:Vendor[];txs:Voucher[];
  entries:GeneralLedgerRow[];usdc:number|null;sol:number|null;pending:number;velocity:number;telegram:boolean};
export type Intent = {vendor_name:string;vendor_address:string;amount:number;gl_code:string;intent_text:string};
export type Decision = "APPROVE"|"APPROVE_ONCE"|"APPROVE_AND_WHITELIST"|"REJECT"|"REJECT_AND_FREEZE";
export const agentId="spendguard-agent-01";
const seeds: [string,string,AccountType,string][]=[
  ["1010","Solana Treasury Vault (USDC)","ASSET","CC-TREASURY"],["1020","Solana Treasury Vault (SOL)","ASSET","CC-TREASURY"],
  ["2010","Pending Agent Disbursements","LIABILITY","CC-CLEARING"],["6110","Cloud & Compute Infrastructure","EXPENSE","CC-ENG"],
  ["6120","AI & LLM API Inference","EXPENSE","CC-AI"],["6130","Data Feeds & Oracles","EXPENSE","CC-DATA"],
  ["6140","Marketing & Growth Automation","EXPENSE","CC-MKT"],["6150","Blockchain Gas & Network Fees","EXPENSE","CC-OPS"],
  ["6199","Uncategorized Operational Expense","EXPENSE","CC-GEN"]];
export function initialState(sandbox:boolean):Snapshot {
  const vendors=["Helius RPC Node","OpenAI Inference Gateway","Pyth Data Feed","GrowthAds Marketing Agency"].map((vendor_name,i)=>({
    vendor_name, vendor_address:"Demo"+String(i+1).repeat(39), default_gl_code:String(6110+i*10)
  }));
  return {policy:{agent_id:agentId,is_frozen:false,cost_center:"CC-ENG",allowed_gl_codes:["6110","6120","6130","6199"]},
    vendors:sandbox?vendors:[],accounts:sandbox?seeds.map(([gl_code,account_name,account_type,cost_center])=>({gl_code,account_name,account_type,cost_center,is_system_default:true})):[],
    txs:[],entries:[],usdc:sandbox?1000:null,sol:sandbox?2:null,pending:0,velocity:0,telegram:false};
}
export const amountText=(value:number|string|null,digits=2)=>value===null?"Unavailable":Number(value).toLocaleString("en-US",{minimumFractionDigits:digits,maximumFractionDigits:6});
export function normalizeGlCodes(value:unknown):string[] {
  if(Array.isArray(value)) return value.map(String).filter(Boolean);
  if(typeof value==="string") {
    const trimmed=value.trim();
    if(!trimmed||trimmed==="{}") return [];
    const inner=trimmed.startsWith("{")&&trimmed.endsWith("}")?trimmed.slice(1,-1):trimmed;
    return inner.split(",").map(item=>item.trim().replace(/^"|"$/g,"")).filter(Boolean);
  }
  return [];
}
export function refreshSandbox(s:Snapshot,now:number) {
  for(const v of s.txs) if(v.status==="SOFT_BLOCK" && Date.parse(v.expires_at!)<=now) v.status="EXPIRED";
  s.pending=s.txs.filter(v=>v.status==="SOFT_BLOCK").reduce((sum,v)=>sum+v.amount_usdc,0);
  s.velocity=s.txs.filter(v=>Date.parse(v.created_at)>now-60000).length;
}
function settle(s:Snapshot,v:Voucher,manual:boolean) {
  if(v.amount_usdc>(s.usdc??0)) throw Error("Sandbox treasury has insufficient USDC.");
  v.status="APPROVED";
  s.usdc=Number(((s.usdc??0)-v.amount_usdc).toFixed(6));
  const journal_id="SIM-"+String(s.entries.length/2+1).padStart(4,"0");
  const rows:GeneralLedgerRow[]=(["DEBIT","CREDIT"] as const).map(side=>{
    const debit=side==="DEBIT";
    const gl_code=debit?v.debit_gl_code:"1010";
    return {entry_id:crypto.randomUUID(),journal_id,tx_id:v.tx_id,timestamp:new Date().toISOString(),agent_id:s.policy.agent_id,
      vendor_name:v.vendor_name,vendor_address:v.vendor_address,cost_center:debit?v.cost_center:"CC-TREASURY",gl_code,
      account_name:s.accounts.find(a=>a.gl_code===gl_code)!.account_name,entry_side:side,debit_usdc:debit?v.amount_usdc:0,
      credit_usdc:debit?0:v.amount_usdc,approval_mode:manual?"MANUAL":"AUTO",gas_fee_sol:null,memo_hash:v.memo_hash,tx_signature:"",solscan_url:""};
  });
  s.entries.unshift(...rows);
}
export async function simulate(s:Snapshot,i:Intent) {
  if(s.policy.is_frozen) throw Error("Unfreeze the sandbox agent before running a scenario.");
  const now=Date.now(); refreshSandbox(s,now);
  const vendor=s.vendors.find(v=>v.vendor_address===i.vendor_address);
  const code=vendor?.default_gl_code??"6199";
  const hard=s.velocity>=5?"VELOCITY_LIMIT":i.amount>200?"EXCEEDS_HARD_CAP":null;
  const soft=!vendor?"UNWHITELISTED_VENDOR":!s.policy.allowed_gl_codes.includes(code)?"UNAUTHORIZED_GL_CODE":i.amount>=10?"AMOUNT_THRESHOLD":null;
  const hash=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(i.intent_text))),b=>b.toString(16).padStart(2,"0")).join("");
  const v:Voucher={tx_id:crypto.randomUUID(),vendor_name:vendor?.vendor_name??i.vendor_name,vendor_address:i.vendor_address,amount_usdc:i.amount,
    status:hard?"HARD_BLOCK":soft?"SOFT_BLOCK":"SIMULATING",block_reason_code:hard??soft,created_at:new Date(now).toISOString(),
    expires_at:soft&&!hard?new Date(now+600000).toISOString():null,debit_gl_code:code,cost_center:s.policy.cost_center,memo_hash:hash,
    memo_payload:{v:1,ag:s.policy.agent_id,vn:vendor?.vendor_name??i.vendor_name,cat:code,ih:hash},velocity_count_60s:s.velocity+1,simulated_balance_diff_usdc:hard?0:i.amount};
  if(hard) s.policy.is_frozen=true;
  if(!hard&&!soft) settle(s,v,false);
  s.txs.unshift(v); refreshSandbox(s,now);
}
export function decideSandbox(s:Snapshot,id:string,decision:Decision,gl?:string) {
  refreshSandbox(s,Date.now());
  const v=s.txs.find(v=>v.tx_id===id);
  if(v?.status!=="SOFT_BLOCK") throw Error("Voucher is no longer pending.");
  if(decision.startsWith("REJECT")) {v.status="REJECTED"; if(decision==="REJECT_AND_FREEZE")s.policy.is_frozen=true;}
  else {
    if(s.policy.is_frozen) throw Error("Unfreeze the agent before approving payment.");
    if(decision==="APPROVE_ONCE"){v.debit_gl_code="6199";v.cost_center="CC-GEN";}
    if(decision==="APPROVE_AND_WHITELIST"){
      if(!gl||!s.policy.allowed_gl_codes.includes(gl)) throw Error("Choose an allowed expense account.");
      v.debit_gl_code=gl;s.vendors.push({vendor_address:v.vendor_address,vendor_name:v.vendor_name,default_gl_code:gl});
    }
    v.memo_payload.cat=v.debit_gl_code;settle(s,v,true);
  }
  refreshSandbox(s,Date.now());
}
