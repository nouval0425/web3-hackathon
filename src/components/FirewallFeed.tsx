import { useState } from "react";
import {amountText,type Snapshot,type Decision} from "@/lib/workspace";
export function FirewallFeed({s,now,busy,decide}:{s:Snapshot;now:number;busy:boolean;decide:(id:string,d:Decision,gl?:string)=>void}){
  const [tab,setTab]=useState<"queue"|"log">("queue");
  const [codes,setCodes]=useState<Record<string,string>>({});
  const pending=s.txs.filter(v=>v.status==="SOFT_BLOCK"&&Date.parse(v.expires_at!)>now);
  const rows=tab==="queue"?pending:s.txs;
  return <section className="panel feed"><header><h2>Firewall feed</h2><span className="count">{s.txs.length} requests</span></header>
  <div className="tabs"><button aria-pressed={tab==="queue"} onClick={()=>setTab("queue")}>Approval queue <b>{pending.length}</b></button>
  <button aria-pressed={tab==="log"} onClick={()=>setTab("log")}>Inspection log</button></div>
  {!rows.length?<div className="empty"><div className="paper" aria-hidden="true"><i/><i/><i/></div><h3>{tab==="queue"?"No vouchers to review":"No inspections yet"}</h3><p>{tab==="queue"?"Run the Inference scenario to send a payment for approval.":"Run a payment to inspect its firewall decision."}</p></div>:
  <ul className="feedlist">{rows.map(v=>{const remaining=Math.max(0,Math.ceil((Date.parse(v.expires_at!) - now)/1000));return <li key={v.tx_id}><div className="spread"><strong>{v.vendor_name}</strong><strong>{amountText(v.amount_usdc)} USDC</strong></div>
  <p className="reason">{(v.block_reason_code??v.status).replaceAll("_"," ").toLowerCase()} · GL {v.debit_gl_code}</p>
  {tab==="queue"?<><p>Clearing 2010 · Expires in {Math.floor(remaining/60)}:{String(remaining%60).padStart(2,"0")}</p><div className="actions">
  {v.block_reason_code==="UNWHITELISTED_VENDOR"?<><button disabled={busy} onClick={()=>decide(v.tx_id,"APPROVE_ONCE")}>Approve once (6199)</button><label>Whitelist account<select value={codes[v.tx_id]??s.policy.allowed_gl_codes[0]} onChange={e=>setCodes({...codes,[v.tx_id]:e.target.value})}>{s.policy.allowed_gl_codes.map(c=><option key={c}>{c}</option>)}</select></label><button disabled={busy} onClick={()=>decide(v.tx_id,"APPROVE_AND_WHITELIST",codes[v.tx_id]??s.policy.allowed_gl_codes[0])}>Approve &amp; whitelist</button></>:<button className="primary" disabled={busy} onClick={()=>decide(v.tx_id,"APPROVE")}>Approve voucher</button>}
  <button disabled={busy} onClick={()=>decide(v.tx_id,"REJECT")}>Reject</button><button disabled={busy} onClick={()=>decide(v.tx_id,"REJECT_AND_FREEZE")}>Reject &amp; freeze</button>{v.blink&&<a href={v.blink} target="_blank" rel="noreferrer">Open Blink</a>}</div></>:
  <details><summary>{v.status==="SOFT_BLOCK"&&remaining===0?"Approval window elapsed":v.status.replaceAll("_"," ")} · Inspection details</summary><p>Balance difference {amountText(v.simulated_balance_diff_usdc)} USDC · Velocity {v.velocity_count_60s}/5</p><code>{v.memo_hash}</code></details>}</li>})}</ul>}</section>;
}
