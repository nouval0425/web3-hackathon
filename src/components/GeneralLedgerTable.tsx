import {useState} from "react";
import type {ExportFormat} from "@/lib/ledger-csv";
import {amountText,type Snapshot} from "@/lib/workspace";
import {Modal} from "./Modal";
export function GeneralLedgerTable({s,download,busy}:{s:Snapshot;download:(f:ExportFormat)=>void;busy:boolean}){
  const [selected,set]=useState("");
  const entry=s.entries.find(e=>e.entry_id===selected);
  const voucher=entry&&s.txs.find(v=>v.tx_id===entry.tx_id);
  const totals=s.entries.reduce((t,e)=>[t[0]+Math.round(Number(e.debit_usdc)*1e6),t[1]+Math.round(Number(e.credit_usdc)*1e6)],[0,0]);
  return <section className="panel ledger"><header><div><h2>General ledger</h2><p>{s.entries.length} entries · {totals[0]===totals[1]?"Balanced":"Out of balance"}</p></div><div className="actions">{(["csv","quickbooks","xero"] as const).map((f,i)=><button disabled={busy} onClick={()=>download(f)} key={f}>{["Audit CSV","QuickBooks","Xero"][i]}</button>)}</div></header>
  <div className="scroll"><table><thead><tr>{["Journal / UTC","Vendor","Cost center","GL account","Debit (USDC)","Credit (USDC)","Audit"].map(x=><th key={x}>{x}</th>)}</tr></thead><tbody>{s.entries.map(e=><tr key={e.entry_id}><td>{e.journal_id}<small>{new Date(e.timestamp).toISOString().slice(0,19).replace("T"," ")}</small></td><td>{e.vendor_name}<small>{e.agent_id}</small></td><td>{e.cost_center}</td><td>{e.gl_code}<small>{e.account_name}</small></td><td>{amountText(e.debit_usdc)}</td><td>{amountText(e.credit_usdc)}</td><td><button onClick={()=>set(e.entry_id)}>Memo</button></td></tr>)}</tbody></table></div>
  {!s.entries.length&&<p className="ledgerempty">Settled payments appear here as a debit and a matching credit.</p>}
  <footer>Total debit <b>{amountText(totals[0]/1e6)}</b> <span>Total credit <b>{amountText(totals[1]/1e6)}</b></span></footer>
  {entry&&<Modal title={entry.journal_id} close={()=>set("")}><p>{entry.approval_mode} approval · Network fee {entry.gas_fee_sol??"unavailable"} SOL</p><pre>{JSON.stringify(voucher?.memo_payload??{ih:entry.memo_hash},null,2)}</pre>{entry.solscan_url&&<a href={entry.solscan_url} rel="noreferrer" target="_blank">View on Solscan</a>}</Modal>}</section>;
}
