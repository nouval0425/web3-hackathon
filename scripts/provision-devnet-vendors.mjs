import { readFile } from "node:fs/promises";
import {
  Connection,
  Keypair,
  PublicKey,
  SystemProgram,
  Transaction,
  TransactionInstruction,
} from "@solana/web3.js";
import postgres from "postgres";

const TOKEN_PROGRAM = new PublicKey("TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA");
const ATA_PROGRAM = new PublicKey("ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL");

function loadDotenv(raw) {
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const idx = trimmed.indexOf("=");
    if (idx === -1) continue;
    const key = trimmed.slice(0, idx).trim();
    const val = trimmed.slice(idx + 1).trim().replace(/^['"]|['"]$/g, "");
    if (key && !process.env[key]) process.env[key] = val;
  }
}

loadDotenv(await readFile(".env", "utf8"));

const rpc = new Connection(process.env.SOLANA_RPC_URL || "https://api.devnet.solana.com", "confirmed");
const usdcMint = new PublicKey(process.env.USDC_MINT);
const programId = new PublicKey(process.env.SPENDGUARD_PROGRAM_ID);
const cfoPubkey = new PublicKey(process.env.CFO_WALLET_PUBKEY);
const agentId = process.env.SPENDGUARD_AGENT_ID || "spendguard-agent-01";
const payerBytes = JSON.parse(await readFile(process.env.AGENT_SESSION_KEYPAIR_FILE, "utf8"));
const payer = Keypair.fromSecretKey(Uint8Array.from(payerBytes));

const [vaultPda] = PublicKey.findProgramAddressSync(
  [Buffer.from("treasury_vault"), cfoPubkey.toBuffer()],
  programId,
);
const [policyPda] = PublicKey.findProgramAddressSync(
  [Buffer.from("agent_policy"), vaultPda.toBuffer(), Buffer.from(agentId)],
  programId,
);

const vendors = [
  { name: "Helius RPC Node", gl: "6110", whitelist: true },
  { name: "OpenAI Inference Gateway", gl: "6120", whitelist: true },
  { name: "Pyth Data Feed", gl: "6130", whitelist: true },
  { name: "GrowthAds Marketing Agency", gl: "6140", whitelist: true },
  { name: "Unknown Node", gl: "6199", whitelist: false },
];

const tx = new Transaction({ feePayer: payer.publicKey });
const provisioned = [];

for (const v of vendors) {
  const owner = Keypair.generate().publicKey;
  const [ata] = PublicKey.findProgramAddressSync(
    [owner.toBuffer(), TOKEN_PROGRAM.toBuffer(), usdcMint.toBuffer()],
    ATA_PROGRAM,
  );
  tx.add(
    new TransactionInstruction({
      programId: ATA_PROGRAM,
      keys: [
        { pubkey: payer.publicKey, isSigner: true, isWritable: true },
        { pubkey: ata, isSigner: false, isWritable: true },
        { pubkey: owner, isSigner: false, isWritable: false },
        { pubkey: usdcMint, isSigner: false, isWritable: false },
        { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
        { pubkey: TOKEN_PROGRAM, isSigner: false, isWritable: false },
      ],
      data: Buffer.from([1]),
    }),
  );
  provisioned.push({ ...v, ata: ata.toBase58() });
}

const latest = await rpc.getLatestBlockhash("confirmed");
tx.recentBlockhash = latest.blockhash;
tx.sign(payer);
const sig = await rpc.sendRawTransaction(tx.serialize(), { preflightCommitment: "confirmed" });
await rpc.confirmTransaction(sig, "confirmed");
console.log("Created 5 Devnet SPL USDC vendor token accounts. Tx:", sig);

const dbUrl = process.env.DATABASE_URL;
const sql = postgres(dbUrl, {
  prepare: false,
  ssl: /supabase\.(co|com)/i.test(dbUrl) ? "require" : undefined,
});

try {
  await sql`
    update public.agent_policies
    set session_pubkey = ${payer.publicKey.toBase58()},
        policy_pda_pubkey = ${policyPda.toBase58()},
        updated_at = now()
    where agent_id = ${agentId}
  `;

  await sql`
    delete from public.vendor_whitelist
    where vendor_address in (
      'Hlius11111111111111111111111111111111111111',
      'OpnAI11111111111111111111111111111111111111',
      'Pyth111111111111111111111111111111111111111',
      'Mktg111111111111111111111111111111111111111'
    )
  `;

  for (const v of provisioned.filter((item) => item.whitelist)) {
    await sql`
      delete from public.vendor_whitelist where vendor_name = ${v.name}
    `;
    await sql`
      insert into public.vendor_whitelist (vendor_address, vendor_name, default_gl_code, is_whitelisted)
      values (${v.ata}, ${v.name}, ${v.gl}, true)
    `;
  }

  console.log("Updated Supabase agent_policies & vendor_whitelist:");
  for (const v of provisioned) {
    console.log(
      ` - ${v.name} (${v.gl}) [${v.whitelist ? "WHITELISTED" : "UNWHITELISTED TEST"}]: ${v.ata}`,
    );
  }
} finally {
  await sql.end();
}
