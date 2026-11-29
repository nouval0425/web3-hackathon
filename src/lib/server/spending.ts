import "server-only";
import { createHash } from "node:crypto";
import { z } from "zod";
import { postSettledDoubleEntryJournal } from "../accounting";
import type { AgentPolicy, ChartOfAccount, TransactionLedgerRow, VendorWhitelistEntry } from "../types";
import { normalizeGlCodes } from "../workspace";
import { db } from "./db";
import { configured, HttpError } from "./http";
import { callFirewall, confirmedSpend, devnet, prepareBlinkFreeze, signAgentSpend, submitPrepared, walletAddress, type Dispatch, type Prepared } from "./solana";

export const txIdSchema = z.string().uuid();
export const expenseCode = z.string().regex(/^6\d{3}$/);
export const executeSchema = z.object({
  agent_id: z.string().min(1).max(32),
  vendor_address: z.string().min(32).max(44),
  vendor_name: z.string().trim().min(1).max(80).refine((v) => Buffer.byteLength(v) <= 80),
  token_symbol: z.literal("USDC"),
  amount: z.number().positive().max(999999.999999),
  gl_code: expenseCode,
  intent_text: z.string().min(1).max(2000).refine((v) => Buffer.byteLength(v) <= 2000),
});
export const decisionSchema = z.object({
  tx_id: txIdSchema,
  decision: z.enum(["APPROVE", "APPROVE_ONCE", "APPROVE_AND_WHITELIST", "REJECT", "REJECT_AND_FREEZE"]),
  override_gl_code: expenseCode.optional(),
});

type Intent = z.infer<typeof executeSchema>;
type Decision = z.infer<typeof decisionSchema>;
type Inspection = {
  status: "READY" | "SOFT_BLOCK" | "HARD_BLOCK";
  reason: string | null;
  simulated_micro_usdc: number;
  cpi_safe: boolean;
  prepared?: Omit<Prepared, "signature">;
};
type Voucher = TransactionLedgerRow;
type Policy = AgentPolicy & { spent_today: number };
type Projection = { status: number; body: Record<string, unknown> };

function micro(amount: number | string) {
  const value = Number(amount) * 1_000_000;
  if (!Number.isSafeInteger(Math.round(value)) || Math.abs(value - Math.round(value)) > 0.0001) {
    throw new HttpError(400, "USDC supports up to six decimal places");
  }
  return Math.round(value);
}

export function publicVoucher(voucher: Voucher) {
  const status = {
    SIMULATING: 202, APPROVED: 200, SOFT_BLOCK: 202,
    HARD_BLOCK: voucher.block_reason_code === "AGENT_FROZEN" ? 423 : 403,
    REJECTED: 200, EXPIRED: 410,
  }[voucher.status];
  return {
    status,
    body: {
      tx_id: voucher.tx_id, status: voucher.status, zone: voucher.zone,
      amount_usd: Number(voucher.amount_usdc), vendor_name: voucher.vendor_name,
      cost_center: voucher.cost_center, resolved_gl_code: voucher.debit_gl_code,
      intent_hash: voucher.memo_hash, memo_payload: voucher.memo_payload,
      block_reason_code: voucher.block_reason_code,
      solana_signature: voucher.tx_signature, solscan_url: voucher.solscan_url,
      journal_id: voucher.journal_id, expires_at: voucher.expires_at,
      simulation: {
        net_balance_diff_usd: Number(voucher.simulated_balance_diff_usdc),
        velocity_count_60s: voucher.velocity_count_60s,
        cpi_safe: voucher.status === "APPROVED" || voucher.status === "SOFT_BLOCK",
      },
    },
  };
}

export async function getVoucher(id: string): Promise<Voucher> {
  if (!txIdSchema.safeParse(id).success) throw new HttpError(400, "Invalid voucher ID");
  const [voucher] = await db()<Voucher[]>`select * from public.transactions_ledger where tx_id = ${id}`;
  if (!voucher) throw new HttpError(404, "Voucher not found");
  return voucher;
}

async function getPolicy(agentId: string): Promise<Policy> {
  const [policy] = await db()<Policy[]>`
    select p.*, coalesce((
      select sum(amount_usdc) from public.transactions_ledger
      where agent_id = p.agent_id and status = 'APPROVED'
        and resolved_at >= date_trunc('day', now(), 'UTC')
    ), 0) as spent_today from public.agent_policies p where agent_id = ${agentId}
  `;
  if (!policy) throw new HttpError(404, "Agent not found");
  return { ...policy, allowed_gl_codes: normalizeGlCodes(policy.allowed_gl_codes) };
}

async function getVendor(address: string) {
  const [vendor] = await db()<VendorWhitelistEntry[]>`
    select * from public.vendor_whitelist where vendor_address = ${address} and is_whitelisted
  `;
  return vendor;
}

async function reserve(intent: Intent, id: string): Promise<Voucher> {
  const amount = micro(intent.amount);
  if (amount <= 0) throw new HttpError(400, "Amount must be at least 0.000001 USDC");
  const address = walletAddress(intent.vendor_address);
  if (intent.agent_id !== configured("SPENDGUARD_AGENT_ID")) throw new HttpError(403, "Agent identity mismatch");
  const hash = createHash("sha256").update(intent.intent_text).digest("hex");
  const vendor = await getVendor(address);
  const code = vendor?.default_gl_code ?? "6199";
  const name = vendor?.vendor_name ?? intent.vendor_name;
  return db().begin(async (sql) => {
    const [policy] = await sql<AgentPolicy[]>`
      select * from public.agent_policies where agent_id = ${intent.agent_id} for update
    `;
    if (!policy) throw new HttpError(404, "Agent not found");
    const [existing] = await sql<Voucher[]>`
      select * from public.transactions_ledger where tx_id = ${id}
    `;
    if (existing) {
      if (existing.agent_id !== intent.agent_id || existing.vendor_address !== address
        || micro(existing.amount_usdc) !== amount || existing.memo_hash !== hash) {
        throw new HttpError(409, "Idempotency key is already in use");
      }
      return existing;
    }
    const [account] = await sql<ChartOfAccount[]>`
      select * from public.chart_of_accounts where gl_code = ${code} and is_active and account_type = 'EXPENSE'
    `;
    if (!account) throw new HttpError(409, "Vendor expense account is inactive");
    const [{ count }] = await sql<{ count: number }[]>`
      select count(*)::int + 1 as count from public.transactions_ledger
      where agent_id = ${intent.agent_id} and created_at >= clock_timestamp() - interval '60 seconds'
    `;
    const [voucher] = await sql<Voucher[]>`
      insert into public.transactions_ledger (
        tx_id, agent_id, vendor_address, vendor_name, amount_usdc, cost_center, debit_gl_code,
        debit_account_name, intent_text, memo_hash, memo_payload, zone, simulated_balance_diff_usdc,
        velocity_count_60s, created_at
      ) values (
        ${id}, ${intent.agent_id}, ${address}, ${name}, ${intent.amount}, ${policy.cost_center}, ${code},
        ${account.account_name}, ${intent.intent_text}, ${hash},
        ${sql.json({ v: 1, ag: intent.agent_id, vn: name, cat: code, ih: hash, id })},
        'ZONE_1_AUTO', 0, ${count}, clock_timestamp()
      ) returning *
    `;
    return voucher;
  });
}

async function inspect(voucher: Voucher, code: string, mode: Dispatch["mode"], manual: boolean): Promise<Inspection> {
  const [policy, vendor] = await Promise.all([getPolicy(voucher.agent_id), getVendor(voucher.vendor_address)]);
  return callFirewall<Inspection>("/inspect-and-sign", {
    tx_id: voucher.tx_id,
    agent_id: voucher.agent_id,
    vendor_address: voucher.vendor_address,
    vendor_name: voucher.vendor_name,
    amount_micro_usdc: micro(voucher.amount_usdc),
    gl_code: code,
    intent_text: voucher.intent_text,
    policy: {
      frozen: policy.is_frozen,
      auto_approve_max: micro(policy.auto_approve_max_usd),
      hard_cap: micro(policy.soft_block_max_usd),
      daily_cap: micro(policy.daily_cap_usd),
      daily_spent: micro(policy.spent_today),
      max_tx_per_minute: policy.max_tx_per_minute,
      allowed_gl_codes: policy.allowed_gl_codes,
    },
    whitelisted_gl_code: vendor?.default_gl_code ?? null,
    velocity_count_60s: voucher.velocity_count_60s,
    expires_at: manual && voucher.expires_at ? Math.floor(new Date(voucher.expires_at).valueOf() / 1000) : null,
    manual,
    blink: mode === "BLINK",
  });
}

export async function getDispatch(id: string) {
  const [dispatch] = await db()<Dispatch[]>`select * from public.spend_dispatches where tx_id = ${id}`;
  return dispatch;
}

async function persistDispatch(
  voucher: Voucher,
  inspection: Inspection,
  chosen: Pick<Dispatch, "decision" | "actor" | "gl_code" | "cost_center" | "mode">,
): Promise<Dispatch> {
  const candidate = inspection.prepared;
  if (!candidate) throw new HttpError(502, "Firewall did not prepare a transaction");
  const expiry = chosen.decision !== "AUTO" && voucher.expires_at
    ? Math.floor(new Date(voucher.expires_at).valueOf() / 1000) : null;
  const prepared = chosen.decision === "REJECT_AND_FREEZE"
    ? { ...candidate, signature: null }
    : await signAgentSpend(candidate, {
        txId: voucher.tx_id, agentId: voucher.agent_id, vendorName: voucher.vendor_name,
        vendorAddress: voucher.vendor_address, amountMicroUsdc: micro(voucher.amount_usdc),
        glCode: chosen.gl_code, memoHash: voucher.memo_hash, expiry, mode: chosen.mode,
      });
  return db().begin(async (sql) => {
    const [current] = await sql<Voucher[]>`
      select * from public.transactions_ledger where tx_id = ${voucher.tx_id} for update
    `;
    const [existing] = await sql<Dispatch[]>`
      select * from public.spend_dispatches where tx_id = ${voucher.tx_id}
    `;
    if (existing) {
      if (existing.decision !== chosen.decision || existing.mode !== chosen.mode || existing.gl_code !== chosen.gl_code) {
        throw new HttpError(409, "Another decision is already awaiting settlement");
      }
      return existing;
    }
    if (chosen.decision === "AUTO" ? current.status !== "SIMULATING" : current.status !== "SOFT_BLOCK") {
      throw new HttpError(409, "Voucher state has changed");
    }
    if (chosen.decision !== "AUTO") assertPending(current);
    const [{ is_frozen }] = await sql<{ is_frozen: boolean }[]>`
      select is_frozen from public.agent_policies where agent_id = ${voucher.agent_id}
    `;
    if (is_frozen) throw new HttpError(423, "Agent is frozen");
    await sql`
      update public.transactions_ledger set simulated_balance_diff_usdc = ${inspection.simulated_micro_usdc / 1_000_000}
      where tx_id = ${voucher.tx_id}
    `;
    const [stored] = await sql<Dispatch[]>`
      insert into public.spend_dispatches ${sql({
        tx_id: voucher.tx_id,
        signed_wire: prepared.transaction,
        expected_signature: prepared.signature,
        last_valid_block_height: prepared.last_valid_block_height,
        ...chosen,
      })} returning *
    `;
    return stored;
  });
}

export async function freezeAgent(agentId: string, reason: string) {
  const [agent] = await db()<AgentPolicy[]>`
    update public.agent_policies set is_frozen = true, freeze_reason = ${reason},
      frozen_at = coalesce(frozen_at, now()), updated_at = now()
    where agent_id = ${agentId} returning *
  `;
  if (!agent) throw new HttpError(404, "Agent not found");
  const result = await callFirewall<{signature: string}>("/freeze", { agent_id: agentId, reason })
    .catch(() => null);
  const status = result ? await devnet().then((rpc) => rpc.getSignatureStatus(result.signature))
    .then((response) => response.value, () => null) : null;
  const freeze_confirmed = !!status && !status.err
    && (status.confirmationStatus === "confirmed" || status.confirmationStatus === "finalized");
  return { is_frozen: true, freeze_tx_signature: result?.signature ?? null, freeze_confirmed };
}

export async function reconcile(voucher: Voucher, dispatch: Dispatch, walletSignature?: string) {
  const signature = dispatch.expected_signature ?? walletSignature;
  if (!signature) return voucher;
  let settled = await confirmedSpend(dispatch, signature);
  if (!settled && dispatch.mode === "SERVER") {
    const policy = await getPolicy(voucher.agent_id);
    if (!policy.is_frozen) {
      await submitPrepared(dispatch);
      for (let attempt = 0; attempt < 10 && !settled; attempt++) {
        await new Promise((resolve) => setTimeout(resolve, 1000));
        settled = await confirmedSpend(dispatch, signature);
      }
    }
  }
  return settled ? postSettledDoubleEntryJournal(dispatch, settled) : voucher;
}

export async function reconcilePendingDispatches(agentId: string) {
  const sql = db();
  const pending = await sql<Dispatch[]>`
    select d.*
    from public.spend_dispatches d
    join public.transactions_ledger t on t.tx_id = d.tx_id
    where t.agent_id = ${agentId}
      and t.status in ('SIMULATING', 'SOFT_BLOCK')
      and d.mode = 'SERVER'
      and d.expected_signature is not null
    order by t.created_at asc
    limit 10
  `;
  for (const dispatch of pending) {
    if (!dispatch.expected_signature) continue;
    const settled = await confirmedSpend(dispatch, dispatch.expected_signature).catch(() => null);
    if (settled) {
      await postSettledDoubleEntryJournal(dispatch, settled).catch(() => undefined);
    }
  }
  await sql`
    update public.transactions_ledger t
    set status = 'REJECTED',
        block_reason_code = coalesce(block_reason_code, 'SIMULATION_FAILED'),
        resolved_at = now()
    where t.agent_id = ${agentId}
      and t.status = 'SIMULATING'
      and t.created_at < now() - interval '2 minutes'
      and not exists (select 1 from public.spend_dispatches d where d.tx_id = t.tx_id)
  `;
}

async function classify(voucher: Voucher, evaluation: Inspection) {
  const hard = evaluation.status === "HARD_BLOCK";
  return db().begin(async (sql) => {
    await sql`select tx_id from public.transactions_ledger where tx_id = ${voucher.tx_id} for update`;
    const [updated] = await sql<Voucher[]>`
      update public.transactions_ledger t set
        status = ${hard ? "HARD_BLOCK" : "SOFT_BLOCK"},
        zone = ${hard ? "ZONE_3_HARD" : "ZONE_2_SOFT"},
        block_reason_code = ${evaluation.reason},
        simulated_balance_diff_usdc = ${evaluation.simulated_micro_usdc / 1_000_000},
        resolved_at = case when ${hard} then now() else null end
      where tx_id = ${voucher.tx_id} and status = 'SIMULATING'
        and not exists (select 1 from public.spend_dispatches where tx_id = t.tx_id)
      returning t.*
    `;
    return updated;
  });
}

export async function executeSpend(intent: Intent, id: string): Promise<Projection> {
  const voucher = await reserve(intent, id);
  if (voucher.status === "SOFT_BLOCK" && voucher.expires_at && new Date(voucher.expires_at).valueOf() <= Date.now()) {
    await expireVoucher(id);
    return publicVoucher(await getVoucher(id));
  }
  if (voucher.status !== "SIMULATING") return publicVoucher(voucher);
  const existing = await getDispatch(id);
  if (existing) return publicVoucher(await reconcile(voucher, existing));
  let evaluation: Inspection;
  try {
    evaluation = await inspect(voucher, voucher.debit_gl_code, "SERVER", false);
  } catch (err) {
    await db()`
      update public.transactions_ledger
      set status = 'REJECTED',
          block_reason_code = 'SIMULATION_FAILED',
          resolved_at = now()
      where tx_id = ${voucher.tx_id} and status = 'SIMULATING'
    `.catch(() => undefined);
    throw err;
  }
  if (evaluation.status === "READY") {
    const dispatch = await persistDispatch(voucher, evaluation, {
      decision: "AUTO", actor: voucher.agent_id, gl_code: voucher.debit_gl_code,
      cost_center: voucher.cost_center, mode: "SERVER",
    });
    return publicVoucher(await reconcile(voucher, dispatch));
  }
  const classified = await classify(voucher, evaluation);
  if (!classified) return publicVoucher(await getVoucher(id));
  const response = publicVoucher(classified);
  if (classified.status === "HARD_BLOCK") {
    if (evaluation.reason !== "AGENT_FROZEN") {
      const freeze = await freezeAgent(voucher.agent_id, evaluation.reason ?? "HARD_BLOCK");
      Object.assign(response.body, {
        agent_is_frozen: freeze.is_frozen, freeze_tx_signature: freeze.freeze_tx_signature,
        kill_switch_activated: freeze.freeze_confirmed,
      });
    }
  } else {
    Object.assign(response.body, {
      clearing_account: "2010 - Pending Agent Disbursements (Clearing)",
      ttl_seconds: 600,
    });
  }
  return response;
}

export function assertPending(voucher: Voucher) {
  if (voucher.status !== "SOFT_BLOCK") throw new HttpError(409, "Voucher is not pending approval");
  if (!voucher.expires_at || new Date(voucher.expires_at).valueOf() <= Date.now()) {
    throw new HttpError(410, "Approval window expired");
  }
}

export async function expireVoucher(id: string) {
  await db().begin(async (sql) => {
    await sql`select tx_id from public.transactions_ledger where tx_id = ${id} for update`;
    await sql`
      update public.transactions_ledger t set status = 'EXPIRED', resolved_at = now()
      where t.tx_id = ${id} and t.status = 'SOFT_BLOCK' and t.expires_at <= now()
        and not exists (select 1 from public.spend_dispatches where tx_id = t.tx_id)
    `;
  });
}

export async function decideSpend(input: Decision, actor: string, mode: Dispatch["mode"] = "SERVER") {
  await expireVoucher(input.tx_id);
  const voucher = await getVoucher(input.tx_id);
  const prior = await getDispatch(input.tx_id);
  if (prior) {
    if (prior.decision !== input.decision || prior.mode !== mode
      || input.override_gl_code && prior.gl_code !== input.override_gl_code) {
      throw new HttpError(409, "Another decision is already awaiting settlement");
    }
    if (mode === "BLINK") assertPending(voucher);
    return { voucher: mode === "SERVER" ? await reconcile(voucher, prior) : voucher, dispatch: prior };
  }
  if (voucher.cfo_decision_type === input.decision && voucher.status === "REJECTED") {
    return { voucher, dispatch: null };
  }
  if (voucher.status === "EXPIRED") throw new HttpError(410, "Approval window expired");
  assertPending(voucher);
  const decision = input.decision;
  if (decision === "REJECT" || decision === "REJECT_AND_FREEZE") {
    if (mode === "BLINK") {
      if (decision === "REJECT") throw new HttpError(400, "Select Reject & Freeze for wallet approval");
      const prepared = await prepareBlinkFreeze(voucher.agent_id, voucher.tx_id);
      const dispatch = await persistDispatch(voucher, {
        status: "READY", reason: null, cpi_safe: true,
        simulated_micro_usdc: micro(voucher.simulated_balance_diff_usdc), prepared,
      }, {
        decision, actor, gl_code: voucher.debit_gl_code, cost_center: voucher.cost_center, mode,
      });
      return { voucher, dispatch };
    }
    const [rejected] = await db().begin(async (sql) => {
      await sql`select tx_id from public.transactions_ledger where tx_id = ${input.tx_id} for update`;
      return sql<Voucher[]>`
        update public.transactions_ledger t set status = 'REJECTED', resolved_at = now(),
          cfo_decision_type = ${decision}, cfo_actor = ${actor}
        where tx_id = ${input.tx_id} and status = 'SOFT_BLOCK' and expires_at > now()
          and not exists (select 1 from public.spend_dispatches where tx_id = t.tx_id)
        returning t.*
      `;
    });
    if (!rejected) throw new HttpError(409, "Voucher state has changed");
    const freeze = decision === "REJECT_AND_FREEZE" ? await freezeAgent(voucher.agent_id, decision) : undefined;
    return { voucher: rejected, dispatch: null, freeze };
  }
  const [vendor, policy] = await Promise.all([getVendor(voucher.vendor_address), getPolicy(voucher.agent_id)]);
  const code = decision === "APPROVE_ONCE" ? "6199"
    : decision === "APPROVE_AND_WHITELIST" ? input.override_gl_code : vendor?.default_gl_code;
  if (!code) throw new HttpError(400, "A whitelisted vendor or explicit expense code is required");
  const [account] = await db()<ChartOfAccount[]>`
    select * from public.chart_of_accounts where gl_code = ${code} and is_active and account_type = 'EXPENSE'
  `;
  if (!account) throw new HttpError(400, "Select an active expense code");
  if (decision === "APPROVE_AND_WHITELIST" && !policy.allowed_gl_codes.includes(code)) {
    throw new HttpError(400, "Expense code is outside the agent's allowed accounts");
  }
  const evaluation = await inspect(voucher, code, mode, true);
  if (evaluation.status !== "READY") {
    if (evaluation.status === "HARD_BLOCK" && evaluation.reason !== "AGENT_FROZEN") {
      await freezeAgent(voucher.agent_id, evaluation.reason ?? "HARD_BLOCK");
    }
    throw new HttpError(evaluation.reason === "AGENT_FROZEN" ? 423 : 403, evaluation.reason ?? "Approval was blocked");
  }
  const dispatch = await persistDispatch(voucher, evaluation, {
    decision, actor, gl_code: code,
    cost_center: decision === "APPROVE_ONCE" ? "CC-GEN" : voucher.cost_center,
    mode,
  });
  return { voucher: mode === "SERVER" ? await reconcile(voucher, dispatch) : voucher, dispatch };
}

export async function settleBlink(id: string, signature: string) {
  const [voucher, dispatch] = await Promise.all([getVoucher(id), getDispatch(id)]);
  if (!dispatch || dispatch.mode !== "BLINK") throw new HttpError(404, "Wallet approval not found");
  if (dispatch.decision === "REJECT_AND_FREEZE") {
    if (voucher.status === "REJECTED") return voucher;
    if (!await confirmedSpend(dispatch, signature)) return voucher;
    return db().begin(async (sql) => {
      await sql`select tx_id from public.transactions_ledger where tx_id = ${id} for update`;
      const [rejected] = await sql<Voucher[]>`
        update public.transactions_ledger set status = 'REJECTED', resolved_at = now(),
          cfo_decision_type = 'REJECT_AND_FREEZE', cfo_actor = ${dispatch.actor}
        where tx_id = ${id} and status in ('SOFT_BLOCK', 'REJECTED')
        returning *
      `;
      if (!rejected) throw new HttpError(409, "Voucher state has changed");
      await sql`
        update public.agent_policies set is_frozen = true, freeze_reason = 'REJECT_AND_FREEZE',
          frozen_at = coalesce(frozen_at, now()), updated_at = now() where agent_id = ${voucher.agent_id}
      `;
      return rejected;
    });
  }
  return reconcile(voucher, dispatch, signature);
}

export async function isPreparedLive(dispatch: Dispatch) {
  return (await (await devnet()).getBlockHeight("confirmed")) <= Number(dispatch.last_valid_block_height);
}
