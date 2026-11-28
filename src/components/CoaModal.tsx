import type {Account} from "@/lib/workspace";
import {Modal} from "./Modal";
export function CoaModal({accounts,close,save,remove,busy,message}:{accounts:Account[];close:()=>void;save:(a:Account)=>void;remove:(code:string)=>void;busy:boolean;message:string}){
  return <Modal title="Chart of accounts" close={close}><form className="accountform" onSubmit={e=>{e.preventDefault();const data=new FormData(e.currentTarget);save({
    gl_code:String(data.get("code")),account_name:String(data.get("name")).trim(),cost_center:String(data.get("center")),account_type:"EXPENSE",is_system_default:false});}}>
    <label>GL code<input name="code" pattern="6[0-9]{3}" required placeholder="6160"/></label><label>Account name<input name="name" required maxLength={120}/></label>
    <label>Cost center<input name="center" required pattern="CC-[A-Z0-9\-]{1,13}" placeholder="CC-ENG"/></label><button className="primary" disabled={busy}>Add account</button></form>
    <p role="status">{message}</p><div className="scroll"><table><thead><tr>{["Code","Account","Type","Cost center","Action"].map(x=><th key={x}>{x}</th>)}</tr></thead><tbody>{accounts.map(a=><tr key={a.gl_code}><td>{a.gl_code}</td><td>{a.account_name}</td><td>{a.account_type}</td><td>{a.cost_center}</td><td>{a.is_system_default?"System default":<button disabled={busy} onClick={()=>remove(a.gl_code)}>Delete {a.gl_code}</button>}</td></tr>)}</tbody></table></div></Modal>;
}
