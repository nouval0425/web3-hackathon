import {type Snapshot,amountText} from "@/lib/workspace";
import { WalletConnectButton } from "./WalletConnectButton";
export function TopBar({state,live,wallet,connect,busy}:{state:Snapshot;live:boolean;wallet:string;connect:()=>void;busy:boolean}){
  return <><header className="mast"><div className="wrap nav"><a href="#main" className="brand"><span className="brandmark" aria-hidden="true">S</span>SpendGuard</a>
  <span className="network">{live?"Solana Devnet":"Local sandbox"}</span><WalletConnectButton wallet={wallet} onClick={connect} busy={busy}/></div></header>
  <section className="wrap summary"><h1>Treasury workspace</h1><p>{live?"Review agent payments, vouchers and settled journals.":"Simulate agent payments and approvals with local test balances."}</p>
  <div className="metrics">{[[ "Treasury balance","1010",amountText(state.usdc),"USDC"],["Network reserve","1020",amountText(state.sol,3),"SOL"],["Pending commitments","2010",live&&!wallet?"Unavailable":amountText(state.pending),"USDC"]].map(([label,code,value,unit])=><div key={code}><div className="metriclabel">{label}<small>{code}</small></div><strong>{value}</strong> <span>{unit}</span></div>)}</div></section></>;
}
