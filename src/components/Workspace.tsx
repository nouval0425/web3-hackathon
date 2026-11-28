"use client";
import {useCallback,useEffect,useRef,useState} from "react";
import {initialState,simulate,decideSandbox,refreshSandbox,type Snapshot,type Intent,type Decision,type Account} from "@/lib/workspace";
import {formatLedgerCsv,type ExportFormat} from "@/lib/ledger-csv";
import {getSupabaseClient} from "@/lib/supabase";
import {TopBar} from "./TopBar";
import {AgentSimulator} from "./AgentSimulator";
import {FirewallFeed} from "./FirewallFeed";
import {GeneralLedgerTable} from "./GeneralLedgerTable";
import {CoaModal} from "./CoaModal";
import {TelegramConfigModal} from "./TelegramConfigModal";
import {Modal} from "./Modal";
import type {PhantomWalletAdapter} from "@solana/wallet-adapter-phantom";

async function api(path:string,method="GET",payload?:unknown,extra:Record<string,string>={}) {
  const {data}=await getSupabaseClient().auth.getSession();
  if(!data.session)throw Error("Connect your CFO wallet to continue.");
  const response=await fetch("/api/dashboard/"+path,{method,cache:"no-store",headers:{"content-type":"application/json",authorization:"Bearer "+data.session.access_token,...extra},
    body:payload===undefined?undefined:JSON.stringify(payload)});
  if(!response.ok){const data=await response.json().catch(()=>null);throw Error(data?.error??"Gateway request failed.");}
  return response;
}
export function Workspace({live}:{live:boolean}){
  const [s,set]=useState(()=>initialState(!live));
  const [wallet,setWallet]=useState("");
  const adapter=useRef<PhantomWalletAdapter|null>(null);
  const [modal,open]=useState("");
  const [busy,setBusy]=useState(false);
  const lock=useRef(false);
  const [message,report]=useState("");
  const [now,tick]=useState(0);
  const [connected,ready]=useState(false);
  const [revision,update]=useState(0);
  const [stream,streamStatus]=useState("Connecting");
  const notify=useCallback(()=>update(n=>n+1),[]);
  useEffect(()=>{tick(Date.now());const t=setInterval(()=>tick(Date.now()),1000);return ()=>clearInterval(t);},[]);
  useEffect(()=>{if(!live && s.txs.length){set(current=>{const copy=structuredClone(current);refreshSandbox(copy,Date.now());
    return copy.velocity!==current.velocity||copy.pending!==current.pending?copy:current;});}},[now,live,s.txs.length]);
  useEffect(()=>{
    if(!live)return;
    try {const client=getSupabaseClient();
      const {data}=client.auth.onAuthStateChange((_event,session)=>{setWallet(session?.user.id??"");if(!session){set(initialState(false));ready(false);}});
      return ()=>data.subscription.unsubscribe();
    }catch(e){report((e as Error).message);}
  },[live]);
  useEffect(()=>{
    if(!live||!wallet)return;
    let active=true;
    api("snapshot").then(r=>r.json()).then((data:Snapshot)=>{if(active){set(data);ready(true);}}).catch(e=>{if(active){ready(false);report(e.message);}});
    return ()=>{active=false;};
  },[live,wallet,revision]);
  useEffect(()=>{
    if(!live||!wallet||!connected)return;
    const client=getSupabaseClient();
    let channel=client.channel("treasury-workspace");
    for(const table of ["agent_policies","transactions_ledger","general_ledger","chart_of_accounts"]){
      channel=channel.on("postgres_changes",{event:"*",schema:"public",table},notify);
    }
    channel.subscribe(status=>streamStatus(status==="SUBSCRIBED"?"Realtime connected":"Refreshing periodically"));
    const interval=setInterval(notify,12000);
    return ()=>{clearInterval(interval);void client.removeChannel(channel);};
  },[live,wallet,connected,notify]);
  async function run(work:()=>Promise<string>){
    if(lock.current)return;
    lock.current=true;setBusy(true);report("");
    try{report(await work());}catch(e){report(e instanceof Error?e.message:"Request failed.");}
    finally{lock.current=false;setBusy(false);}
  }
  function connect(){void run(async()=>{
    if(!live){open("wallet");return "";}
    const client=getSupabaseClient();
    if(wallet){await client.auth.signOut({scope:"local"});await adapter.current?.disconnect();return "Wallet disconnected.";}
    const {PhantomWalletAdapter}=await import("@solana/wallet-adapter-phantom");
    const provider=adapter.current??new PhantomWalletAdapter();adapter.current=provider;
    await provider.connect();
    if(!provider.publicKey)throw Error("Unlock Phantom and connect your CFO wallet.");
    const {error}=await client.auth.signInWithWeb3({chain:"solana",statement:"Sign in to review SpendGuard treasury payments.",wallet:{
      publicKey:provider.publicKey,signMessage:bytes=>provider.signMessage(bytes)
    }});
    if(error)throw error;return "Checking CFO access.";
  });}
  const disabled=busy||(live&&!connected);
  function submit(intent:Intent,burst:boolean){void run(async()=>{
    if(!intent.vendor_address)throw Error("Enter the provisioned vendor token account in Payment details.");
    const copy=structuredClone(s);
    const count=burst?6:1;
    for(let n=0;n<count;n++){
      if(live){
        const response=await fetchResult("execute",{...intent,agent_id:s.policy.agent_id,token_symbol:"USDC"},{"idempotency-key":crypto.randomUUID()});
        notify();
        if(response.status==="SIMULATING"){await api("decision?tx_id="+encodeURIComponent(response.tx_id));notify();}
        if(response.status==="HARD_BLOCK")return "Payment blocked. Check the inspection log.";
      }else{await simulate(copy,intent);if(copy.policy.is_frozen)break;}
    }
    if(!live)set(copy);
    return burst?"Burst inspected. Review the firewall feed.":"Payment inspected.";
  });}
  async function fetchResult(path:string,payload:unknown,headers:Record<string,string>={}){
    const {data}=await getSupabaseClient().auth.getSession();
    if(!data.session)throw Error("Sign in with your CFO wallet.");
    const result=await fetch("/api/dashboard/"+path,{method:"POST",headers:{"content-type":"application/json",authorization:"Bearer "+data.session.access_token,...headers},body:JSON.stringify(payload)});
    const value=await result.json();if(!result.ok&&value.status!=="HARD_BLOCK")throw Error(value.error??"Request failed.");return value;
  }
  function decide(id:string,d:Decision,code?:string){void run(async()=>{
    if(live){await fetchResult("decision",{tx_id:id,decision:d,override_gl_code:code});notify();}
    else {const copy=structuredClone(s);decideSandbox(copy,id,d,code);set(copy);}
    return "Voucher decision recorded.";
  });}
  function save(a:Account){void run(async()=>{
    if(!a.account_name.trim())throw Error("Enter an account name.");
    if(live){await api("coa","POST",a);notify();}
    else{if(s.accounts.some(v=>v.gl_code===a.gl_code))throw Error("That GL code already exists.");set({...s,accounts:[...s.accounts,a].sort((a,b)=>a.gl_code.localeCompare(b.gl_code))});}
    return "Account "+a.gl_code+" added.";
  });}
  function remove(code:string){void run(async()=>{
    if(live){await api("coa?gl_code="+code,"DELETE");notify();}
    else{if(s.entries.some(e=>e.gl_code===code))throw Error("Account has posted journals.");set({...s,accounts:s.accounts.filter(a=>a.gl_code!==code||a.is_system_default)});}
    return "Account "+code+" deleted.";
  });}
  function download(f:ExportFormat){void run(async()=>{
    const blob=live?await (await api("export?format="+f)).blob():new Blob([formatLedgerCsv(s.entries,f)],{type:"text/csv"});
    const url=URL.createObjectURL(blob),a=document.createElement("a");a.href=url;a.download="spendguard-"+(live?"":"sandbox-")+f+".csv";a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
    return "CSV exported.";
  });}
  function toggle(){void run(async()=>{
    if(live&&s.policy.is_frozen){
      const {Transaction}=await import("@solana/web3.js");
      const {PhantomWalletAdapter}=await import("@solana/wallet-adapter-phantom");
      const provider=adapter.current??new PhantomWalletAdapter();adapter.current=provider;await provider.connect();
      const prepared=await (await api("unfreeze","POST",{})).json();
      const signed=await provider.signTransaction(Transaction.from(Buffer.from(prepared.wire,"base64")));
      await api("unfreeze","POST",{signed:signed.serialize().toString("base64")});notify();
    }else if(live){await api("freeze","POST",{agent_id:s.policy.agent_id,reason:"CFO kill switch"});notify();}
    else set({...s,policy:{...s.policy,is_frozen:!s.policy.is_frozen}});
    open("");return s.policy.is_frozen?"Agent unfrozen.":"Agent freeze requested.";
  });}
  return <><TopBar state={s} live={live} wallet={wallet} connect={connect} busy={busy}/><main id="main" className="wrap">
    <div className="toolbar"><div className="agentstatus"><i aria-hidden="true" className={s.policy.is_frozen?"stopped":""}/>{live&&!connected?"Awaiting CFO access":s.policy.is_frozen?"Agent frozen":"Agent active"}</div><div className="actions">
    <button disabled={disabled} onClick={()=>{report("");open("coa");}}>Chart of accounts</button><button disabled={disabled} onClick={()=>open("telegram")}>Telegram</button>
    <button disabled={disabled} onClick={()=>open("faucet")}>Faucet</button><button disabled={disabled} onClick={()=>open("freeze")}>{s.policy.is_frozen?"Unfreeze agent":"Freeze agent"}</button></div></div>
    <div role="status" className="feedback">{busy?"Processing…":message||(live?(wallet?(connected?stream:"Loading treasury…"):"Connect your CFO wallet to load the treasury."):"")}{live&&wallet&&!connected&&<button onClick={notify}>Retry</button>}</div>
    <div className="columns"><AgentSimulator s={s} live={live} busy={disabled} submit={submit}/><FirewallFeed s={s} now={now} decide={decide} busy={disabled}/></div>
    <GeneralLedgerTable s={s} download={download} busy={disabled}/></main>
    {modal==="coa"&&<CoaModal accounts={s.accounts} close={()=>open("")} save={save} remove={remove} busy={busy} message={message}/>}
    {modal==="telegram"&&<TelegramConfigModal close={()=>open("")} live={live} configured={s.telegram}/>}
    {modal==="wallet"&&<Modal title="CFO wallet" close={()=>open("")}><p>This workspace uses local test balances. A configured Devnet workspace connects your CFO wallet through Phantom.</p></Modal>}
    {modal==="freeze"&&<Modal title={s.policy.is_frozen?"Unfreeze agent?":"Freeze agent?"} close={()=>open("")}><p>{s.policy.is_frozen?"Allow the agent to submit new payments.":"Stop new payments from "+s.policy.agent_id+"."}</p><button disabled={busy} className="primary" onClick={toggle}>Confirm {s.policy.is_frozen?"unfreeze":"freeze"}</button><p role="status">{message}</p></Modal>}
    {modal==="faucet"&&<Modal title={live?"Devnet faucet":"Sandbox faucet"} close={()=>open("")}><p>{live?"Request 1 Devnet SOL for the configured CFO wallet.":"Add 1 simulated SOL to the network reserve."}</p>
      <button disabled={busy} className="primary" onClick={()=>void run(async()=>{if(live){const data=await (await api("faucet","POST",{})).json();open("");return "Airdrop submitted: "+data.signature;}
        set({...s,sol:(s.sol??0)+1});open("");return "Added 1 sandbox SOL.";})}>Request 1 SOL</button><p role="status">{message}</p></Modal>}
  </>;
}
