import type { GeneralLedgerRow } from './types';

export type ExportFormat = "csv" | "quickbooks" | "xero";

function csvText(value: string | Date): string {
  const text = value instanceof Date ? value.toISOString() : value;
  const guarded = /^[\s\uFEFF]*[=+@-]|^[\t\r\n]/.test(text) ? `'${text}` : text;
  return `"${guarded.replaceAll('"', '""')}"`;
}

export function formatLedgerCsv(entries: GeneralLedgerRow[], format: ExportFormat): string {
  const headers = {
    csv: "Journal_ID,Timestamp,Agent,Cost_Center,Vendor,GL_Code,Account_Name,Debit_USDC,Credit_USDC,Memo_Hash,Solscan_URL",
    quickbooks: "JournalNo,JournalDate,AccountName,Debits,Credits,Description,Class",
    xero: "*Narration,*Date,*AccountCode,*TaxRate,*Amount,TrackingName1",
  };
  const lines = entries.map((row) => {
    const timestamp = new Date(row.timestamp).toISOString();
    const date = timestamp.slice(0, 10);
    const debit = Number(row.debit_usdc).toFixed(6);
    const credit = Number(row.credit_usdc).toFixed(6);
    if (format === "quickbooks") {
      return [csvText(row.journal_id), date, csvText(`${row.gl_code} ${row.account_name}`),
        debit, credit, csvText(row.memo_hash), csvText(row.cost_center)].join(",");
    }
    if (format === "xero") {
      return [csvText(row.journal_id), date, row.gl_code, "Tax Exempt (0%)",
        row.entry_side === "DEBIT" ? debit : `-${credit}`, csvText(row.cost_center)].join(",");
    }
    return [
      row.journal_id, timestamp, row.agent_id, row.cost_center, row.vendor_name, row.gl_code, row.account_name,
    ].map(csvText).concat(debit, credit, csvText(row.memo_hash), csvText(row.solscan_url)).join(",");
  });
  return [headers[format], ...lines].join("\r\n") + "\r\n";
}
