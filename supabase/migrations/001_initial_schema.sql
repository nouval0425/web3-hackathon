BEGIN;

SET LOCAL search_path = public, pg_catalog;

CREATE TYPE account_type_enum AS ENUM ('ASSET', 'LIABILITY', 'EXPENSE');

CREATE TABLE chart_of_accounts (
    gl_code TEXT PRIMARY KEY CHECK (gl_code ~ '^[0-9]{4}$'),
    account_name TEXT NOT NULL,
    account_type account_type_enum NOT NULL,
    cost_center TEXT NOT NULL,
    is_system_default BOOLEAN NOT NULL DEFAULT FALSE,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
INSERT INTO chart_of_accounts (gl_code, account_name, account_type, cost_center, is_system_default, is_active) VALUES
('1010', 'Solana Treasury Vault (USDC)', 'ASSET', 'CC-TREASURY', TRUE, TRUE),
('1020', 'Solana Treasury Vault (SOL)', 'ASSET', 'CC-TREASURY', TRUE, TRUE),
('2010', 'Pending Agent Disbursements (Clearing)', 'LIABILITY', 'CC-CLEARING', TRUE, TRUE),
('6110', 'Cloud & Compute Infrastructure', 'EXPENSE', 'CC-ENG', TRUE, TRUE),
('6120', 'AI & LLM API Inference', 'EXPENSE', 'CC-AI', TRUE, TRUE),
('6130', 'Data Feeds & Oracles', 'EXPENSE', 'CC-DATA', TRUE, TRUE),
('6140', 'Marketing & Growth Automation', 'EXPENSE', 'CC-MKT', TRUE, TRUE),
('6150', 'Blockchain Gas & Network Fees', 'EXPENSE', 'CC-OPS', TRUE, TRUE),
('6199', 'Uncategorized Operational Expense', 'EXPENSE', 'CC-GEN', TRUE, TRUE);

CREATE TABLE agent_policies (
    agent_id TEXT PRIMARY KEY,
    agent_name TEXT NOT NULL,
    session_pubkey TEXT NOT NULL,
    policy_pda_pubkey TEXT NOT NULL,
    cost_center TEXT NOT NULL DEFAULT 'CC-ENG',
    allowed_gl_codes TEXT[] NOT NULL DEFAULT ARRAY['6110','6120','6130','6199'],
    auto_approve_max_usd NUMERIC(12, 6) NOT NULL DEFAULT 10.000000,
    soft_block_max_usd NUMERIC(12, 6) NOT NULL DEFAULT 200.000000,
    daily_cap_usd NUMERIC(12, 6) NOT NULL DEFAULT 1000.000000,
    daily_spent_usd NUMERIC(12, 6) NOT NULL DEFAULT 0.000000,
    max_tx_per_minute INTEGER NOT NULL DEFAULT 5,
    is_frozen BOOLEAN NOT NULL DEFAULT FALSE,
    freeze_reason TEXT,
    frozen_at TIMESTAMPTZ,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
-- Wallet and PDA identifiers in this seed are placeholders for devnet provisioning.
INSERT INTO agent_policies (
    agent_id, agent_name, session_pubkey, policy_pda_pubkey,
    cost_center, allowed_gl_codes, auto_approve_max_usd, soft_block_max_usd,
    daily_cap_usd, max_tx_per_minute, is_frozen
) VALUES (
    'spendguard-agent-01',
    'Infra & AI Procurement Agent',
    'Agnt111111111111111111111111111111111111111',
    'Plcy111111111111111111111111111111111111111',
    'CC-ENG',
    ARRAY['6110','6120','6130','6199'],
    10.000000,
    200.000000,
    1000.000000,
    5,
    FALSE
);

CREATE TABLE vendor_whitelist (
    vendor_address TEXT PRIMARY KEY,
    vendor_name TEXT NOT NULL,
    default_gl_code TEXT NOT NULL REFERENCES chart_of_accounts(gl_code),
    is_whitelisted BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
-- Demo addresses are placeholder identifiers, not payment destinations.
INSERT INTO vendor_whitelist (vendor_address, vendor_name, default_gl_code, is_whitelisted) VALUES
('Hlius11111111111111111111111111111111111111', 'Helius RPC Node', '6110', TRUE),
('OpnAI11111111111111111111111111111111111111', 'OpenAI Inference Gateway', '6120', TRUE),
('Pyth111111111111111111111111111111111111111', 'Pyth Data Feed', '6130', TRUE),
('Mktg111111111111111111111111111111111111111', 'GrowthAds Marketing Agency', '6140', TRUE);
-- untuk menguji skenario SOFT_BLOCK: UNWHITELISTED_VENDOR & alur Approve Once -> 6199.

CREATE TYPE firewall_status_enum AS ENUM (
    'SIMULATING',
    'APPROVED',
    'SOFT_BLOCK',
    'HARD_BLOCK',
    'REJECTED',
    'EXPIRED'
);

CREATE TYPE firewall_zone_enum AS ENUM ('ZONE_1_AUTO', 'ZONE_2_SOFT', 'ZONE_3_HARD');
CREATE TYPE approval_mode_enum AS ENUM ('AUTO', 'MANUAL');

CREATE TABLE transactions_ledger (
    tx_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    journal_id TEXT UNIQUE,
    agent_id TEXT NOT NULL REFERENCES agent_policies(agent_id),
    vendor_address TEXT NOT NULL,
    vendor_name TEXT NOT NULL,
    amount_usdc NUMERIC(12, 6) NOT NULL,
    cost_center TEXT NOT NULL,
    approval_mode approval_mode_enum NULL,
    debit_gl_code TEXT NOT NULL REFERENCES chart_of_accounts(gl_code),
    debit_account_name TEXT NOT NULL,
    credit_gl_code TEXT NOT NULL DEFAULT '1010' REFERENCES chart_of_accounts(gl_code),
    credit_account_name TEXT NOT NULL DEFAULT 'Solana Treasury Vault (USDC)',
    commitment_tag_gl_code TEXT NOT NULL DEFAULT '2010',
    intent_text TEXT NOT NULL,
    memo_hash TEXT NOT NULL,
    memo_payload JSONB NOT NULL,
    tx_signature TEXT UNIQUE,
    solscan_url TEXT,
    gas_fee_sol NUMERIC(18, 9) NULL,
    zone firewall_zone_enum NOT NULL,
    status firewall_status_enum NOT NULL DEFAULT 'SIMULATING',
    block_reason_code TEXT,
    simulated_balance_diff_usdc NUMERIC(12, 6) NOT NULL,
    velocity_count_60s INTEGER NOT NULL,
    cfo_decision_type TEXT,
    cfo_actor TEXT,
    expires_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    resolved_at TIMESTAMPTZ
);

CREATE INDEX idx_tx_ledger_agent_created ON transactions_ledger(agent_id, created_at DESC);
CREATE INDEX idx_tx_ledger_status_expires ON transactions_ledger(status, expires_at);

CREATE TYPE entry_side_enum AS ENUM ('DEBIT', 'CREDIT');

CREATE TABLE general_ledger (
    entry_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    journal_id TEXT NOT NULL,
    tx_id UUID NOT NULL REFERENCES transactions_ledger(tx_id),
    timestamp TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    agent_id TEXT NOT NULL REFERENCES agent_policies(agent_id),
    cost_center TEXT NOT NULL,
    vendor_name TEXT NOT NULL,
    vendor_address TEXT NOT NULL,
    approval_mode approval_mode_enum NOT NULL,
    gl_code TEXT NOT NULL REFERENCES chart_of_accounts(gl_code),
    account_name TEXT NOT NULL,
    entry_side entry_side_enum NOT NULL,
    debit_usdc NUMERIC(12, 6) NOT NULL DEFAULT 0.000000,
    credit_usdc NUMERIC(12, 6) NOT NULL DEFAULT 0.000000,
    gas_fee_sol NUMERIC(18, 9) NULL,
    memo_hash TEXT NOT NULL,
    tx_signature TEXT NOT NULL,
    solscan_url TEXT NOT NULL,
    CONSTRAINT chk_positive_amounts CHECK (debit_usdc >= 0 AND credit_usdc >= 0),
    CONSTRAINT chk_one_side_nonzero CHECK (
        (entry_side = 'DEBIT' AND debit_usdc > 0 AND credit_usdc = 0) OR
        (entry_side = 'CREDIT' AND credit_usdc > 0 AND debit_usdc = 0)
    )
);

CREATE INDEX idx_gl_journal_id ON general_ledger(journal_id);
CREATE INDEX idx_gl_timestamp ON general_ledger(timestamp DESC);

ALTER TABLE transactions_ledger
    ADD CONSTRAINT tx_commitment_tag CHECK (commitment_tag_gl_code = '2010'),
    ADD FOREIGN KEY (commitment_tag_gl_code) REFERENCES chart_of_accounts(gl_code),
    ADD CONSTRAINT tx_treasury_credit CHECK (credit_gl_code = '1010'),
    ADD CONSTRAINT tx_soft_block_expiry CHECK (status <> 'SOFT_BLOCK' OR expires_at IS NOT NULL),
    ADD CONSTRAINT tx_journal_requires_settlement CHECK (
        journal_id IS NULL OR (status = 'APPROVED' AND nullif(btrim(tx_signature), '') IS NOT NULL)
    ),
    ADD UNIQUE (tx_id, journal_id, tx_signature);

CREATE FUNCTION public.set_soft_block_expiry()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
    IF NEW.status = 'SOFT_BLOCK' AND NEW.expires_at IS NULL THEN
        NEW.expires_at := statement_timestamp() + interval '600 seconds';
    END IF;
    RETURN NEW;
END;
$$;

CREATE TRIGGER set_soft_block_expiry
BEFORE INSERT OR UPDATE OF status, expires_at ON transactions_ledger
FOR EACH ROW EXECUTE FUNCTION public.set_soft_block_expiry();

ALTER TABLE general_ledger
    DROP CONSTRAINT general_ledger_tx_id_fkey,
    ADD FOREIGN KEY (tx_id, journal_id, tx_signature)
        REFERENCES transactions_ledger(tx_id, journal_id, tx_signature),
    ADD UNIQUE (tx_id, entry_side);

CREATE FUNCTION public.check_journal_balance()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
    IF EXISTS (
        SELECT 1
        FROM public.general_ledger
        WHERE tx_id IN (OLD.tx_id, NEW.tx_id)
        GROUP BY tx_id
        HAVING count(*) <> 2 OR sum(debit_usdc) <> sum(credit_usdc)
    ) THEN
        RAISE EXCEPTION 'A posted journal requires one balanced debit and credit pair'
            USING ERRCODE = '23514';
    END IF;
    RETURN NULL;
END;
$$;

-- Write both journal rows in the same database transaction.
CREATE CONSTRAINT TRIGGER check_journal_balance
AFTER INSERT OR UPDATE OR DELETE ON general_ledger
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION public.check_journal_balance();

ALTER TABLE chart_of_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE agent_policies ENABLE ROW LEVEL SECURITY;
ALTER TABLE vendor_whitelist ENABLE ROW LEVEL SECURITY;
ALTER TABLE transactions_ledger ENABLE ROW LEVEL SECURITY;
ALTER TABLE general_ledger ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE chart_of_accounts, agent_policies, vendor_whitelist,
    transactions_ledger, general_ledger FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE chart_of_accounts, agent_policies,
    vendor_whitelist, transactions_ledger, general_ledger TO service_role;

ALTER PUBLICATION supabase_realtime ADD TABLE
    public.agent_policies, public.transactions_ledger, public.general_ledger, public.chart_of_accounts;

COMMIT;
