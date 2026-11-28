import "server-only";
import { db } from "./server/db";
import { HttpError } from "./server/http";
import type { Dispatch } from "./server/solana";
import type { TransactionLedgerRow } from "./types";

export async function postSettledDoubleEntryJournal(
  dispatch: Dispatch,
  settlement: { signature: string; feeLamports: number },
) {
  return db().begin(async (sql) => {
    const [voucher] = await sql<TransactionLedgerRow[]>`
      select * from public.transactions_ledger where tx_id = ${dispatch.tx_id} for update
    `;
    if (!voucher) throw new HttpError(404, "Voucher not found");
    if (voucher.status === "APPROVED") {
      if (voucher.tx_signature !== settlement.signature) throw new HttpError(409, "Voucher already settled");
      return voucher;
    }
    if (voucher.status !== "SIMULATING" && voucher.status !== "SOFT_BLOCK") {
      throw new HttpError(409, "Voucher cannot be settled");
    }
    const [account] = await sql<{ account_name: string }[]>`
      select account_name from public.chart_of_accounts where gl_code = ${dispatch.gl_code}
    `;
    const [{ journal_id }] = await sql<{ journal_id: string }[]>`
      select 'JRN-' || to_char(now() at time zone 'UTC', 'YYYYMMDD') || '-' ||
        (select lpad(n, greatest(4, length(n)), '0') from (select nextval('public.spendguard_journal_seq')::text n) s)
        as journal_id
    `;
    const approval = dispatch.decision === "AUTO" ? "AUTO" : "MANUAL";
    const fee = (settlement.feeLamports / 1_000_000_000).toFixed(9);
    const solscan = `https://solscan.io/tx/${settlement.signature}?cluster=devnet`;
    const [updated] = await sql<TransactionLedgerRow[]>`
      update public.transactions_ledger set
        status = 'APPROVED', journal_id = ${journal_id}, approval_mode = ${approval},
        cfo_decision_type = ${dispatch.decision}, cfo_actor = ${dispatch.actor},
        debit_gl_code = ${dispatch.gl_code}, debit_account_name = ${account.account_name},
        cost_center = ${dispatch.cost_center}, gas_fee_sol = ${fee}, tx_signature = ${settlement.signature},
        solscan_url = ${solscan}, resolved_at = now(),
        memo_payload = jsonb_set(memo_payload, '{cat}', to_jsonb(${dispatch.gl_code}::text))
      where tx_id = ${voucher.tx_id}
      returning *
    `;
    const common = {
      journal_id,
      tx_id: voucher.tx_id,
      agent_id: voucher.agent_id,
      vendor_name: voucher.vendor_name,
      vendor_address: voucher.vendor_address,
      approval_mode: approval,
      gas_fee_sol: fee,
      memo_hash: voucher.memo_hash,
      tx_signature: settlement.signature,
      solscan_url: solscan,
    };
    await sql`insert into public.general_ledger ${sql([
      {
        ...common,
        cost_center: dispatch.cost_center,
        gl_code: dispatch.gl_code,
        account_name: account.account_name,
        entry_side: "DEBIT",
        debit_usdc: voucher.amount_usdc,
        credit_usdc: 0,
      },
      {
        ...common,
        cost_center: "CC-TREASURY",
        gl_code: "1010",
        account_name: "Solana Treasury Vault (USDC)",
        entry_side: "CREDIT",
        debit_usdc: 0,
        credit_usdc: voucher.amount_usdc,
      },
    ])}`;
    if (dispatch.decision === "APPROVE_AND_WHITELIST") {
      await sql`
        insert into public.vendor_whitelist (vendor_address, vendor_name, default_gl_code)
        values (${voucher.vendor_address}, ${voucher.vendor_name}, ${dispatch.gl_code})
        on conflict (vendor_address) do update set vendor_name = excluded.vendor_name,
          default_gl_code = excluded.default_gl_code, is_whitelisted = true
      `;
    }
    return updated;
  });
}

export { formatLedgerCsv, type ExportFormat } from "./ledger-csv";
