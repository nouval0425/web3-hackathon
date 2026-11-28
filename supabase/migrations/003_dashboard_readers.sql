BEGIN;
CREATE TABLE public.dashboard_readers (
    user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE
);
ALTER TABLE public.dashboard_readers ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.dashboard_readers FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.dashboard_readers TO authenticated, service_role;
CREATE POLICY read_own_membership ON public.dashboard_readers FOR SELECT TO authenticated USING (user_id = (SELECT auth.uid()));
DO $$
DECLARE t text;
BEGIN
    FOREACH t IN ARRAY ARRAY['chart_of_accounts','agent_policies','transactions_ledger','general_ledger'] LOOP
        EXECUTE format('GRANT SELECT ON public.%I TO authenticated', t);
        EXECUTE format('CREATE POLICY dashboard_read ON public.%I FOR SELECT TO authenticated USING (EXISTS (SELECT 1 FROM public.dashboard_readers WHERE user_id = (SELECT auth.uid())))', t);
    END LOOP;
END;
$$;
COMMIT;
