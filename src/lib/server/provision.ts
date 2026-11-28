import "server-only";
import { createHash } from "node:crypto";
import { PublicKey, SystemProgram, Transaction, TransactionInstruction } from "@solana/web3.js";
import { db } from "./db";
import { configured, HttpError } from "./http";
import { devnet, matchesWalletSignedTransaction } from "./solana";

const TOKEN_PROGRAM = new PublicKey("TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA");
const ATA_PROGRAM = new PublicKey("ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL");

function discriminator(name: string) {
  return createHash("sha256").update(`global:${name}`).digest().subarray(0, 8);
}

function borshString(value: string) {
  const bytes = Buffer.from(value, "utf8");
  const len = Buffer.alloc(4);
  len.writeUInt32LE(bytes.length, 0);
  return Buffer.concat([len, bytes]);
}

function u64LE(value: bigint) {
  const buf = Buffer.alloc(8);
  buf.writeBigUInt64LE(value, 0);
  return buf;
}

export async function provision(request: Request) {
  const agentId = configured("SPENDGUARD_AGENT_ID");
  const programId = new PublicKey(configured("SPENDGUARD_PROGRAM_ID"));
  const authority = new PublicKey(configured("CFO_WALLET_PUBKEY"));
  const cosigner = new PublicKey(configured("FIREWALL_COSIGNER_PUBKEY"));
  const sessionSigner = new PublicKey(configured("AGENT_SESSION_PUBKEY"));
  const usdcMint = new PublicKey(configured("USDC_MINT"));
  const expectedVaultToken = new PublicKey(configured("TREASURY_USDC_TOKEN_ACCOUNT"));

  const [vaultPda] = PublicKey.findProgramAddressSync(
    [Buffer.from("treasury_vault"), authority.toBuffer()],
    programId,
  );
  const [policyPda] = PublicKey.findProgramAddressSync(
    [Buffer.from("agent_policy"), vaultPda.toBuffer(), Buffer.from(agentId)],
    programId,
  );
  const [vaultAta] = PublicKey.findProgramAddressSync(
    [vaultPda.toBuffer(), TOKEN_PROGRAM.toBuffer(), usdcMint.toBuffer()],
    ATA_PROGRAM,
  );
  if (!vaultAta.equals(expectedVaultToken)) {
    throw new HttpError(
      503,
      `TREASURY_USDC_TOKEN_ACCOUNT must be ${vaultAta.toBase58()} for this CFO wallet and program.`,
    );
  }

  const [policyRow] = await db()`
    select cost_center, soft_block_max_usd, daily_cap_usd
    from public.agent_policies
    where agent_id = ${agentId}
  `;
  if (!policyRow) throw new HttpError(503, "Seed agent_policies in Supabase before provisioning.");

  const costCenter = String(policyRow.cost_center || "CC-ENG");
  const hardCapMicro = BigInt(Math.round(Number(policyRow.soft_block_max_usd ?? 200) * 1_000_000));
  const dailyCapMicro = BigInt(Math.round(Number(policyRow.daily_cap_usd ?? 1000) * 1_000_000));

  const rpc = await devnet();
  const vaultAccount = await rpc.getAccountInfo(vaultPda, "confirmed");

  function build(blockhash: string) {
    const tx = new Transaction({ feePayer: authority, recentBlockhash: blockhash });

    tx.add(
      new TransactionInstruction({
        programId: ATA_PROGRAM,
        keys: [
          { pubkey: authority, isSigner: true, isWritable: true },
          { pubkey: vaultAta, isSigner: false, isWritable: true },
          { pubkey: vaultPda, isSigner: false, isWritable: false },
          { pubkey: usdcMint, isSigner: false, isWritable: false },
          { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
          { pubkey: TOKEN_PROGRAM, isSigner: false, isWritable: false },
        ],
        data: Buffer.from([1]),
      }),
    );

    if (!vaultAccount) {
      tx.add(
        new TransactionInstruction({
          programId,
          keys: [
            { pubkey: authority, isSigner: true, isWritable: true },
            { pubkey: vaultPda, isSigner: false, isWritable: true },
            { pubkey: usdcMint, isSigner: false, isWritable: false },
            { pubkey: vaultAta, isSigner: false, isWritable: false },
            { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
          ],
          data: Buffer.concat([discriminator("initialize_vault"), cosigner.toBuffer()]),
        }),
      );
    }

    tx.add(
      new TransactionInstruction({
        programId,
        keys: [
          { pubkey: authority, isSigner: true, isWritable: true },
          { pubkey: vaultPda, isSigner: false, isWritable: false },
          { pubkey: policyPda, isSigner: false, isWritable: true },
          { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
        ],
        data: Buffer.concat([
          discriminator("upsert_agent_policy"),
          borshString(agentId),
          sessionSigner.toBuffer(),
          borshString(costCenter),
          u64LE(hardCapMicro),
          u64LE(dailyCapMicro),
        ]),
      }),
    );

    return tx;
  }

  const body = (await request.json().catch(() => ({}))) as { signed?: unknown };
  if (!body.signed) {
    const head = await rpc.getLatestBlockhash("confirmed");
    return Response.json({
      wire: build(head.blockhash).serialize({ requireAllSignatures: false }).toString("base64"),
      vault: vaultPda.toBase58(),
      policy: policyPda.toBase58(),
      treasuryUsdc: vaultAta.toBase58(),
    });
  }

  if (typeof body.signed !== "string" || body.signed.length > 2400) {
    throw new HttpError(400, "Invalid signed provisioning transaction.");
  }
  const signedTx = Transaction.from(Buffer.from(body.signed, "base64"));
  if (!signedTx.recentBlockhash || !matchesWalletSignedTransaction(signedTx, build(signedTx.recentBlockhash), authority)) {
    throw new HttpError(403, "Signed transaction does not match vault provisioning payload.");
  }

  const signature = await rpc.sendRawTransaction(signedTx.serialize(), {
    preflightCommitment: "confirmed",
  });
  const confirmation = await rpc.confirmTransaction(signature, "confirmed");
  if (confirmation.value.err) {
    throw new HttpError(409, "Devnet rejected vault provisioning transaction.");
  }

  await db()`
    update public.agent_policies
    set session_pubkey = ${sessionSigner.toBase58()},
        policy_pda_pubkey = ${policyPda.toBase58()},
        updated_at = now()
    where agent_id = ${agentId}
  `;

  return Response.json({
    signature,
    vault: vaultPda.toBase58(),
    policy: policyPda.toBase58(),
    treasuryUsdc: vaultAta.toBase58(),
  });
}
