import {useState} from "react";
import {type Intent,type Snapshot} from "@/lib/workspace";
const presets=[
  ["Infrastructure",4.5,"6110","Helius RPC Node"],["Inference",45,"6120","OpenAI Inference Gateway"],["Restricted GL",8,"6140","GrowthAds Marketing Agency"],
  ["Unknown vendor",15,"6199","Unknown Node"],["Hard cap",500,"6110","Helius RPC Node"]
] as const;
export function AgentSimulator({s,submit,busy,live}:{s:Snapshot;submit:(i:Intent,burst:boolean)=>void;busy:boolean;live:boolean}){
  function preset(index:number):Intent{
    const [,amount,gl_code,vendor_name]=presets[index];
    const vendor=s.vendors.find(v=>v.vendor_name===vendor_name);
    return {amount,gl_code,vendor_name,vendor_address:vendor?.vendor_address??(live?"":"Demo"+"9".repeat(39)),intent_text:"Pay "+vendor_name+" invoice"};
  }
  const [selected,choose]=useState(0);
  const [initial,setInitial]=useState<Intent|null>(null);
  const value=initial??preset(selected);
  function edit(patch:Partial<Intent>){setInitial({...value,...patch});choose(-1);}
  return <section className="panel simulator"><div className="agent"><div className="spread"><span>Agent simulator</span><small>{s.policy.is_frozen?"Frozen":"Session policy"}</small></div>
  <h2>{s.policy.agent_id}</h2><div className="agentmeta">{s.policy.cost_center} <span>·</span> {s.velocity} / 5 requests per minute</div></div>
  <form onSubmit={e=>{e.preventDefault();submit(value,false);}}><fieldset><legend>Payment scenario</legend><div className="chips">{presets.map(([name],i)=><button key={name} type="button" aria-pressed={selected===i} onClick={()=>{choose(i);setInitial(null);}}>{name}</button>)}</div></fieldset>
  <div className="formgrid"><label>Vendor name<input required maxLength={80} value={value.vendor_name} onChange={e=>edit({vendor_name:e.target.value})}/></label>
  <label>Amount (USDC)<input type="number" min="0.000001" max="999999.999999" step="0.000001" required value={value.amount||""} onChange={e=>edit({amount:Number(e.target.value)})}/></label></div>
  <details><summary>Payment details</summary><label>Vendor token account<input required={live} value={value.vendor_address} onChange={e=>edit({vendor_address:e.target.value})}/></label>
  <label>GL code<input required pattern="6[0-9]{3}" value={value.gl_code} onChange={e=>edit({gl_code:e.target.value})}/></label><label>Payment intent<input required value={value.intent_text} onChange={e=>edit({intent_text:e.target.value})}/></label>
  <p>Allowed accounts · {s.policy.allowed_gl_codes.join(", ")}</p></details>
  <div className="actions"><button className="primary" disabled={busy||s.policy.is_frozen}>Run payment</button><button type="button" disabled={busy||s.policy.is_frozen} onClick={()=>submit(preset(0),true)}>Run velocity burst</button></div></form></section>;
}
