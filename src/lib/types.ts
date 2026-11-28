export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[];

export type AccountType = "ASSET" | "LIABILITY" | "EXPENSE";
export type FirewallStatus =
  | "SIMULATING"
  | "APPROVED"
  | "SOFT_BLOCK"
  | "HARD_BLOCK"
  | "REJECTED"
  | "EXPIRED";
export type FirewallZone = "ZONE_1_AUTO" | "ZONE_2_SOFT" | "ZONE_3_HARD";
export type ApprovalMode = "AUTO" | "MANUAL";
export type EntrySide = "DEBIT" | "CREDIT";

export type ChartOfAccount = {
  gl_code: string;
  account_name: string;
  account_type: AccountType;
  cost_center: string;
  is_system_default: boolean;
  is_active: boolean;
  created_at: string;
};

export type AgentPolicy = {
  agent_id: string;
  agent_name: string;
  session_pubkey: string;
  policy_pda_pubkey: string;
  cost_center: string;
  allowed_gl_codes: string[];
  auto_approve_max_usd: number;
  soft_block_max_usd: number;
  daily_cap_usd: number;
  daily_spent_usd: number;
  max_tx_per_minute: number;
  is_frozen: boolean;
  freeze_reason: string | null;
  frozen_at: string | null;
  updated_at: string;
};

export type VendorWhitelistEntry = {
  vendor_address: string;
  vendor_name: string;
  default_gl_code: string;
  is_whitelisted: boolean;
  created_at: string;
};

export type TransactionLedgerRow = {
  tx_id: string;
  journal_id: string | null;
  agent_id: string;
  vendor_address: string;
  vendor_name: string;
  amount_usdc: number;
  cost_center: string;
  approval_mode: ApprovalMode | null;
  debit_gl_code: string;
  debit_account_name: string;
  credit_gl_code: string;
  credit_account_name: string;
  commitment_tag_gl_code: string;
  intent_text: string;
  memo_hash: string;
  memo_payload: Json;
  tx_signature: string | null;
  solscan_url: string | null;
  gas_fee_sol: number | null;
  zone: FirewallZone;
  status: FirewallStatus;
  block_reason_code: string | null;
  simulated_balance_diff_usdc: number;
  velocity_count_60s: number;
  cfo_decision_type: string | null;
  cfo_actor: string | null;
  expires_at: string | null;
  created_at: string;
  resolved_at: string | null;
};

export type GeneralLedgerRow = {
  entry_id: string;
  journal_id: string;
  tx_id: string;
  timestamp: string;
  agent_id: string;
  cost_center: string;
  vendor_name: string;
  vendor_address: string;
  approval_mode: ApprovalMode;
  gl_code: string;
  account_name: string;
  entry_side: EntrySide;
  debit_usdc: number;
  credit_usdc: number;
  gas_fee_sol: number | null;
  memo_hash: string;
  tx_signature: string;
  solscan_url: string;
};

type Table<Row, RequiredColumns extends keyof Row, Relationships extends object[] = []> = {
  Row: Row;
  Insert: Pick<Row, RequiredColumns> & Partial<Omit<Row, RequiredColumns>>;
  Update: Partial<Row>;
  Relationships: Relationships;
};

type ForeignKey<Name extends string, Columns extends string[], TableName extends string, ReferencedColumns extends string[]> = {
  foreignKeyName: Name;
  columns: Columns;
  isOneToOne: false;
  referencedRelation: TableName;
  referencedColumns: ReferencedColumns;
};

export type Database = {
  public: {
    Tables: {
      chart_of_accounts: Table<ChartOfAccount, "gl_code" | "account_name" | "account_type" | "cost_center">;
      agent_policies: Table<AgentPolicy, "agent_id" | "agent_name" | "session_pubkey" | "policy_pda_pubkey">;
      vendor_whitelist: Table<
        VendorWhitelistEntry,
        "vendor_address" | "vendor_name" | "default_gl_code",
        [ForeignKey<"vendor_whitelist_default_gl_code_fkey", ["default_gl_code"], "chart_of_accounts", ["gl_code"]>]
      >;
      transactions_ledger: Table<
        TransactionLedgerRow,
        | "agent_id"
        | "vendor_address"
        | "vendor_name"
        | "amount_usdc"
        | "cost_center"
        | "debit_gl_code"
        | "debit_account_name"
        | "intent_text"
        | "memo_hash"
        | "memo_payload"
        | "zone"
        | "simulated_balance_diff_usdc"
        | "velocity_count_60s",
        [
          ForeignKey<"transactions_ledger_agent_id_fkey", ["agent_id"], "agent_policies", ["agent_id"]>,
          ForeignKey<"transactions_ledger_debit_gl_code_fkey", ["debit_gl_code"], "chart_of_accounts", ["gl_code"]>,
          ForeignKey<"transactions_ledger_credit_gl_code_fkey", ["credit_gl_code"], "chart_of_accounts", ["gl_code"]>,
          ForeignKey<"transactions_ledger_commitment_tag_gl_code_fkey", ["commitment_tag_gl_code"], "chart_of_accounts", ["gl_code"]>
        ]
      >;
      general_ledger: Table<
        GeneralLedgerRow,
        Exclude<keyof GeneralLedgerRow, "entry_id" | "timestamp" | "debit_usdc" | "credit_usdc" | "gas_fee_sol">,
        [
          ForeignKey<"general_ledger_agent_id_fkey", ["agent_id"], "agent_policies", ["agent_id"]>,
          ForeignKey<"general_ledger_gl_code_fkey", ["gl_code"], "chart_of_accounts", ["gl_code"]>,
          ForeignKey<"general_ledger_tx_id_journal_id_tx_signature_fkey", ["tx_id", "journal_id", "tx_signature"], "transactions_ledger", ["tx_id", "journal_id", "tx_signature"]>
        ]
      >;
    };
    Views: Record<never, never>;
    Functions: Record<never, never>;
    Enums: {
      account_type_enum: AccountType;
      firewall_status_enum: FirewallStatus;
      firewall_zone_enum: FirewallZone;
      approval_mode_enum: ApprovalMode;
      entry_side_enum: EntrySide;
    };
    CompositeTypes: Record<never, never>;
  };
};
