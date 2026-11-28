export function WalletConnectButton({wallet,onClick,busy}:{wallet:string;onClick:()=>void;busy:boolean}){
  return <button className="primary" disabled={busy} onClick={onClick}>{wallet?"Disconnect wallet":"Connect CFO wallet"}</button>;
}
