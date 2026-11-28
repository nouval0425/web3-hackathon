import { formatLedgerCsv } from "@/lib/accounting";
import { db } from "@/lib/server/db";
import { HttpError, requireRole, route } from "@/lib/server/http";
import type { GeneralLedgerRow } from "@/lib/types";

export async function GET(request: Request) {
  return route(async () => {
    requireRole(request, "cfo");
    const format = new URL(request.url).searchParams.get("format") ?? "csv";
    if (format !== "csv" && format !== "quickbooks" && format !== "xero") {
      throw new HttpError(400, "Choose csv, quickbooks, or xero");
    }
    const rows = await db()<GeneralLedgerRow[]>`
      select gl.* from public.general_ledger gl join public.transactions_ledger t using (tx_id)
      where t.status = 'APPROVED' order by gl.timestamp, gl.journal_id, gl.entry_side
    `;
    return new Response(formatLedgerCsv(rows, format), { headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="spendguard-${format}.csv"`,
      "Cache-Control": "no-store",
    } });
  });
}
