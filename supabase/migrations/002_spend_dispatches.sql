BEGIN;

CREATE SEQUENCE public.spendguard_journal_seq;

CREATE TABLE public.spend_dispatches (
    tx_id uuid PRIMARY KEY REFERENCES public.transactions_ledger(tx_id),
    signed_wire text NOT NULL,
    expected_signature text UNIQUE,
    last_valid_block_height bigint NOT NULL CHECK (last_valid_block_height >= 0),
    decision text NOT NULL CHECK (decision IN ('AUTO', 'APPROVE', 'APPROVE_ONCE', 'APPROVE_AND_WHITELIST', 'REJECT_AND_FREEZE')),
    actor text NOT NULL,
    gl_code text NOT NULL REFERENCES public.chart_of_accounts(gl_code),
    cost_center text NOT NULL,
    mode text NOT NULL CHECK (mode IN ('SERVER', 'BLINK')),
    created_at timestamptz NOT NULL DEFAULT NOW(),
    CHECK ((mode = 'SERVER') = (expected_signature IS NOT NULL)),
    CHECK (decision <> 'REJECT_AND_FREEZE' OR mode = 'BLINK')
);

ALTER TABLE public.spend_dispatches ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.spend_dispatches FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.spend_dispatches TO service_role;
GRANT USAGE ON SEQUENCE public.spendguard_journal_seq TO service_role;

COMMIT;
