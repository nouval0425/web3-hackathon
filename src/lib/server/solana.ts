import "server-only";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { Connection, Keypair, PublicKey, SYSVAR_INSTRUCTIONS_PUBKEY, Transaction, TransactionInstruction } from "@solana/web3.js";
import bs58 from "bs58";
import { HttpError, configured } from "./http";

const GENESIS_DEVNET = "EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG";
const MEMO_PROGRAM = new PublicKey("MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr");
const TOKEN_PROGRAM = new PublicKey("TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA");
let connection: Promise<Connection> | undefined;

export type Dispatch = {
  tx_id: string;
  signed_wire: string;
  expected_signature: string | null;
  last_valid_block_height: string | number;
  decision: "AUTO" | "APPROVE" | "APPROVE_ONCE" | "APPROVE_AND_WHITELIST" | "REJECT_AND_FREEZE";
  actor: string;
  gl_code: string;
  cost_center: string;
  mode: "SERVER" | "BLINK";
};

export type Prepared = {
  transaction: string;
  signature: string | null;
  last_valid_block_height: number;
};

export function devnet(): Promise<Connection> {
  connection ??= (async () => {
    const rpc = new Connection(process.env.SOLANA_RPC_URL || "https://api.devnet.solana.com", {
      commitment: "confirmed",
      disableRetryOnRateLimit: true,
    });
    if (await rpc.getGenesisHash() !== GENESIS_DEVNET) throw new HttpError(503, "Expected a Devnet RPC");
    return rpc;
  })().catch((error: unknown) => {
    connection = undefined;
    if (error instanceof HttpError) throw error;
    throw new HttpError(502, "Solana RPC is unavailable");
  });
  return connection;
}

export function walletAddress(value: string): string {
  try {
    return new PublicKey(value).toBase58();
  } catch {
    throw new HttpError(400, "Invalid Solana address");
  }
}

export async function callFirewall<T>(path: "/inspect-and-sign" | "/freeze", body: unknown): Promise<T> {
  const origin = process.env.FIREWALL_URL || "http://127.0.0.1:8081";
  const token = configured("FIREWALL_INTERNAL_TOKEN");
  const response = await fetch(new URL(path, origin), {
    method: "POST",
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: JSON.stringify(body),
    cache: "no-store",
    signal: AbortSignal.timeout(28000),
  }).catch(() => { throw new HttpError(502, "Firewall service is unavailable"); });
  if (!response.ok) {
    const detail = await response.json().catch(() => null) as { error?: string } | null;
    console.error("[SpendGuard firewall error]", response.status, detail);
    throw new HttpError(
      response.status >= 400 && response.status < 500 ? response.status : 502,
      detail?.error || "Firewall could not safely evaluate the request",
    );
  }
  return response.json() as Promise<T>;
}

export async function submitPrepared(dispatch: Dispatch): Promise<void> {
  const rpc = await devnet();
  if (!dispatch.expected_signature) throw new HttpError(409, "CFO wallet signature required");
  const height = await rpc.getBlockHeight("confirmed");
  if (height > Number(dispatch.last_valid_block_height)) return;
  await rpc.sendRawTransaction(Buffer.from(dispatch.signed_wire, "base64"), {
    preflightCommitment: "confirmed",
    maxRetries: 2,
  }).catch(() => undefined);
}

export async function confirmedSpend(dispatch: Dispatch, signature: string) {
  if (!/^[1-9A-HJ-NP-Za-km-z]{64,88}$/.test(signature)) throw new HttpError(400, "Invalid transaction signature");
  if (dispatch.expected_signature && signature !== dispatch.expected_signature) {
    throw new HttpError(409, "Signature does not match the dispatch");
  }
  const rpc = await devnet();
  const result = await rpc.getTransaction(signature, {
    commitment: "confirmed",
    maxSupportedTransactionVersion: 0,
  });
  if (!result?.meta) return null;
  if (result.transaction.signatures[0] !== signature) {
    throw new HttpError(502, "RPC confirmation returned a different signature");
  }
  const expected = Transaction.from(Buffer.from(dispatch.signed_wire, "base64")).serializeMessage();
  const observed = Buffer.from(result.transaction.message.serialize());
  if (!observed.equals(expected)) throw new HttpError(409, "Confirmed message does not match the voucher");
  if (result.meta.err) throw new HttpError(409, "Solana rejected the guarded transaction");
  return { signature, feeLamports: result.meta.fee };
}

type ExpectedSpend = {
  txId: string;
  agentId: string;
  vendorAddress: string;
  vendorName: string;
  amountMicroUsdc: number;
  glCode: string;
  memoHash: string;
  expiry: number | null;
  mode: Dispatch["mode"];
};

export async function signAgentSpend(
  prepared: Omit<Prepared, "signature">,
  spend: ExpectedSpend,
): Promise<Prepared> {
  const inlineKeypair = process.env.AGENT_SESSION_KEYPAIR_JSON?.trim();
  let loaded: unknown;
  if (inlineKeypair) {
    try {
      loaded = JSON.parse(inlineKeypair);
    } catch {
      throw new HttpError(503, "AGENT_SESSION_KEYPAIR_JSON is invalid JSON");
    }
  } else {
    loaded = await readFile(configured("AGENT_SESSION_KEYPAIR_FILE"), "utf8")
      .then((data) => JSON.parse(data))
      .catch(() => { throw new HttpError(503, "Agent signing key is unavailable"); });
  }
  if (!Array.isArray(loaded) || loaded.length !== 64
    || !loaded.every((value: unknown) => Number.isInteger(value) && Number(value) >= 0 && Number(value) <= 255)) {
    throw new HttpError(503, "Agent signing key is invalid");
  }
  const agent = Keypair.fromSecretKey(Uint8Array.from(loaded));
  const cosigner = new PublicKey(configured("FIREWALL_COSIGNER_PUBKEY"));
  const authority = new PublicKey(configured("CFO_WALLET_PUBKEY"));
  const program = new PublicKey(configured("SPENDGUARD_PROGRAM_ID"));
  const payer = spend.mode === "BLINK" ? authority : agent.publicKey;
  if (agent.publicKey.toBase58() !== configured("AGENT_SESSION_PUBKEY")
    || agent.publicKey.equals(cosigner) || agent.publicKey.equals(authority) || authority.equals(cosigner)) {
    throw new HttpError(503, "Solana signing identities are inconsistent");
  }
  const [vault] = PublicKey.findProgramAddressSync([Buffer.from("treasury_vault"), authority.toBuffer()], program);
  const [policy] = PublicKey.findProgramAddressSync([Buffer.from("agent_policy"), vault.toBuffer(), Buffer.from(spend.agentId)], program);
  const expectedAccounts = [
    vault, policy, agent.publicKey, cosigner, new PublicKey(configured("USDC_MINT")),
    new PublicKey(configured("TREASURY_USDC_TOKEN_ACCOUNT")), new PublicKey(spend.vendorAddress),
    TOKEN_PROGRAM, SYSVAR_INSTRUCTIONS_PUBKEY,
  ];
  const data = Buffer.alloc(57 + (spend.expiry === null ? 0 : 8));
  instructionDiscriminator("execute_guarded_spend").copy(data, 0);
  data.writeBigUInt64LE(BigInt(spend.amountMicroUsdc), 8);
  data.writeUInt32LE(4, 16);
  data.write(spend.glCode, 20, 4, "ascii");
  Buffer.from(spend.memoHash, "hex").copy(data, 24);
  if (spend.expiry !== null) {
    data.writeUInt8(1, 56);
    data.writeBigInt64LE(BigInt(spend.expiry), 57);
  }
  const expectedMemo = JSON.stringify({
    v: 1, ag: spend.agentId, vn: spend.vendorName, cat: spend.glCode, ih: spend.memoHash, id: spend.txId,
  });
  const transaction = Transaction.from(Buffer.from(prepared.transaction, "base64"));
  const [memo, instruction] = transaction.instructions;
  const cosignature = transaction.signatures.find(({ publicKey }) => publicKey.equals(cosigner));
  if (transaction.instructions.length !== 2 || !transaction.feePayer?.equals(payer)
    || transaction.signatures.length !== (spend.mode === "BLINK" ? 3 : 2)
    || !cosignature?.signature || !transaction.verifySignatures(false)
    || !memo.programId.equals(MEMO_PROGRAM) || memo.keys.length !== 0 || memo.data.toString("utf8") !== expectedMemo
    || !instruction.programId.equals(program) || !instruction.data.equals(data)
    || instruction.keys.length !== expectedAccounts.length
    || !instruction.keys.every(({ pubkey }, index) => pubkey.equals(expectedAccounts[index]))) {
    throw new HttpError(502, "Firewall transaction does not match the approved spend");
  }
  transaction.partialSign(agent);
  const wire = transaction.serialize({ requireAllSignatures: spend.mode === "SERVER" });
  return {
    ...prepared,
    transaction: wire.toString("base64"),
    signature: spend.mode === "SERVER" && transaction.signature ? bs58.encode(transaction.signature) : null,
  };
}

function instructionDiscriminator(name: string) {
  return createHash("sha256").update(`global:${name}`).digest().subarray(0, 8);
}

const COMPUTE_BUDGET_PROGRAM = new PublicKey("ComputeBudget111111111111111111111111111111");
const PHANTOM_LIGHTHOUSE_PROGRAM = new PublicKey("L2TExMFKdjpN9kozasaurPirfHy9P8sbXoAN1qA3S95");

// Phantom prepends ComputeBudget and optional Lighthouse guard instructions when signing.
export function matchesWalletSignedTransaction(
  signedTx: Transaction,
  expectedTx: Transaction,
  expectedPayer: PublicKey,
): boolean {
  if (!signedTx.recentBlockhash || !signedTx.feePayer?.equals(expectedPayer) || !signedTx.verifySignatures()) {
    console.error("[SpendGuard wallet verify] invalid blockhash, payer, or signature");
    return false;
  }
  // Round-trip expectedTx through Solana's Message compiler so per-tx account writability promotion matches.
  const normalizedExpected = Transaction.from(
    expectedTx.serialize({ requireAllSignatures: false, verifySignatures: false }),
  );
  const core = signedTx.instructions.filter(
    (ix) => !ix.programId.equals(COMPUTE_BUDGET_PROGRAM) && !ix.programId.equals(PHANTOM_LIGHTHOUSE_PROGRAM),
  );
  if (core.length !== normalizedExpected.instructions.length) {
    console.error("[SpendGuard wallet verify] instruction count mismatch", {
      got: core.map((ix) => ix.programId.toBase58()),
      expected: normalizedExpected.instructions.map((ix) => ix.programId.toBase58()),
    });
    return false;
  }
  const ok = core.every((ix, i) => {
    const exp = normalizedExpected.instructions[i];
    return (
      ix.programId.equals(exp.programId) &&
      ix.data.equals(exp.data) &&
      ix.keys.length === exp.keys.length &&
      ix.keys.every(
        (k, j) =>
          k.pubkey.equals(exp.keys[j].pubkey) &&
          k.isSigner === exp.keys[j].isSigner &&
          k.isWritable === exp.keys[j].isWritable,
      )
    );
  });
  if (!ok) {
    console.error("[SpendGuard wallet verify] instruction payload/account mismatch");
  }
  return ok;
}

export async function prepareBlinkFreeze(agentId: string, txId: string): Promise<Prepared> {
  const programId = new PublicKey(configured("SPENDGUARD_PROGRAM_ID"));
  const authority = new PublicKey(configured("CFO_WALLET_PUBKEY"));
  const [vault] = PublicKey.findProgramAddressSync([Buffer.from("treasury_vault"), authority.toBuffer()], programId);
  const [policy] = PublicKey.findProgramAddressSync([Buffer.from("agent_policy"), vault.toBuffer(), Buffer.from(agentId)], programId);
  const reason = Buffer.from(`REJECT_AND_FREEZE:${txId}`);
  const size = Buffer.alloc(4);
  size.writeUInt32LE(reason.length);
  const discriminator = instructionDiscriminator("emergency_freeze");
  const latest = await (await devnet()).getLatestBlockhash("confirmed");
  const transaction = new Transaction({ feePayer: authority, recentBlockhash: latest.blockhash });
  transaction.add(new TransactionInstruction({
    programId,
    keys: [
      { pubkey: authority, isSigner: true, isWritable: false },
      { pubkey: vault, isSigner: false, isWritable: false },
      { pubkey: policy, isSigner: false, isWritable: true },
    ],
    data: Buffer.concat([discriminator, size, reason]),
  }));
  return {
    transaction: transaction.serialize({ requireAllSignatures: false, verifySignatures: false }).toString("base64"),
    signature: null,
    last_valid_block_height: latest.lastValidBlockHeight,
  };
}
