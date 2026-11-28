import { createHash } from "node:crypto";
import { PublicKey, Transaction, TransactionInstruction } from "@solana/web3.js";
import { db } from "./db";
import { configured, HttpError } from "./http";
import { devnet, matchesWalletSignedTransaction } from "./solana";
export async function unfreeze(request:Request){
  const agent=configured("SPENDGUARD_AGENT_ID");
  const [state]=await db()`select frozen_at from public.agent_policies where agent_id=${agent} and is_frozen`;
  if(!state?.frozen_at)throw new HttpError(409,"Agent is already active.");
  const epoch=new Date(state.frozen_at).toISOString();
  const rpc=await devnet(),authority=new PublicKey(configured("CFO_WALLET_PUBKEY")),programId=new PublicKey(configured("SPENDGUARD_PROGRAM_ID"));
  const [vault]=PublicKey.findProgramAddressSync([Buffer.from("treasury_vault"),authority.toBuffer()],programId);
  const [policy]=PublicKey.findProgramAddressSync([Buffer.from("agent_policy"),vault.toBuffer(),Buffer.from(agent)],programId);
  function build(blockhash:string){
    return new Transaction({feePayer:authority,recentBlockhash:blockhash}).add(
      new TransactionInstruction({programId:new PublicKey("MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr"),keys:[],data:Buffer.from("Unfreeze "+agent+" "+epoch)}),
      new TransactionInstruction({programId,keys:[{pubkey:authority,isSigner:true,isWritable:false},{pubkey:vault,isSigner:false,isWritable:false},{pubkey:policy,isSigner:false,isWritable:true}],data:createHash("sha256").update("global:unfreeze_agent").digest().subarray(0,8)}));
  }
  const {signed}=await request.json();
  if(!signed){const head=await rpc.getLatestBlockhash();return Response.json({wire:build(head.blockhash).serialize({requireAllSignatures:false}).toString("base64")});}
  if(typeof signed!=="string"||signed.length>1800)throw new HttpError(400,"Invalid wallet transaction.");
  const tx=Transaction.from(Buffer.from(signed,"base64"));
  if(!tx.recentBlockhash||!matchesWalletSignedTransaction(tx,build(tx.recentBlockhash),authority))throw new HttpError(403,"The signed transaction does not match this freeze.");
  const sig=await rpc.sendRawTransaction(tx.serialize());
  const result=await rpc.confirmTransaction(sig,"confirmed");
  if(result.value.err)throw new HttpError(409,"Devnet rejected the unfreeze.");
  await db()`update public.agent_policies set is_frozen=false, freeze_reason=null,frozen_at=null,updated_at=now()
    where agent_id=${agent} and date_trunc('milliseconds',frozen_at)=${epoch}::timestamptz`;
  return Response.json({signature:sig});
}
