import { z } from "zod";
import { db } from "@/lib/server/db";
import { HttpError, parse, requireRole, route } from "@/lib/server/http";
import { expenseCode } from "@/lib/server/spending";
import type { ChartOfAccount } from "@/lib/types";

const payload = z.object({
  gl_code: expenseCode,
  account_name: z.string().trim().min(1).max(120),
  cost_center: z.string().regex(/^CC-[A-Z0-9-]{1,13}$/),
});

export async function GET(request: Request) {
  return route(async () => {
    requireRole(request, "cfo");
    const accounts = await db()<ChartOfAccount[]>`select * from public.chart_of_accounts order by gl_code`;
    return Response.json(accounts, { headers: { "Cache-Control": "no-store" } });
  });
}

export async function POST(request: Request) {
  return route(async () => {
    requireRole(request, "cfo");
    const body = await parse(request, payload);
    const [account] = await db()<ChartOfAccount[]>`
      insert into public.chart_of_accounts (gl_code, account_name, cost_center, account_type)
      values (${body.gl_code}, ${body.account_name}, ${body.cost_center}, 'EXPENSE')
      returning *
    `;
    return Response.json(account, { status: 201 });
  });
}

export async function DELETE(request: Request) {
  return route(async () => {
    requireRole(request, "cfo");
    const code = new URL(request.url).searchParams.get("gl_code");
    if (!code || !/^\d{4}$/.test(code)) throw new HttpError(400, "Invalid GL code");
    const deleted = await db().begin(async (sql) => {
      const [account] = await sql<ChartOfAccount[]>`
        select * from public.chart_of_accounts where gl_code = ${code} for update
      `;
      if (!account) throw new HttpError(404, "GL account not found");
      if (account.is_system_default) throw new HttpError(400, "System accounts cannot be deleted");
      const [used] = await sql`select 1 from public.general_ledger where gl_code = ${code} limit 1`;
      if (used) throw new HttpError(400, "This account has posted journal entries");
      const [removed] = await sql`delete from public.chart_of_accounts where gl_code = ${code} returning gl_code`;
      return removed;
    });
    return Response.json(deleted);
  });
}
