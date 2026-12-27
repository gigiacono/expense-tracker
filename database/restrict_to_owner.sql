-- Limita tutti i dati all'unico utente registrato in Supabase (Authentication > Users).
-- Da eseguire nel SQL Editor SOLO dopo aver verificato che il login funziona nell'app online.
-- È una transazione unica: se qualcosa non va, non cambia nulla.
-- Per tornare indietro: restrict_to_owner_rollback.sql

DO $$
DECLARE
  owner_id uuid;
  t text;
  p record;
BEGIN
  IF (SELECT count(*) FROM auth.users) <> 1 THEN
    RAISE EXCEPTION 'Serve esattamente un utente in Authentication > Users, trovati: %',
      (SELECT count(*) FROM auth.users);
  END IF;
  SELECT id INTO owner_id FROM auth.users;

  FOREACH t IN ARRAY ARRAY[
    'transactions', 'categories', 'merchant_rules', 'monthly_balances',
    'budget_config', 'category_macro_mapping', 'recurring_exclusions'
  ] LOOP
    -- Le policy si sommano: una vecchia policy aperta renderebbe inutile quella nuova
    FOR p IN SELECT policyname FROM pg_policies WHERE schemaname = 'public' AND tablename = t LOOP
      EXECUTE format('DROP POLICY %I ON public.%I', p.policyname, t);
    END LOOP;

    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('REVOKE ALL ON public.%I FROM anon', t);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON public.%I TO authenticated', t);
    EXECUTE format(
      'CREATE POLICY "Solo proprietario" ON public.%I FOR ALL TO authenticated '
      'USING ((SELECT auth.uid()) = %L::uuid) WITH CHECK ((SELECT auth.uid()) = %L::uuid)',
      t, owner_id, owner_id
    );
  END LOOP;
END $$;
