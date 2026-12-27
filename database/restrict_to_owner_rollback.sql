-- EMERGENZA: riapre i dati a chiunque, com'era prima del login.
-- Da usare solo se resti fuori dall'app, e per il minor tempo possibile.

DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'transactions', 'categories', 'merchant_rules', 'monthly_balances',
    'budget_config', 'category_macro_mapping', 'recurring_exclusions'
  ] LOOP
    EXECUTE format('DROP POLICY IF EXISTS "Solo proprietario" ON public.%I', t);
    EXECUTE format('DROP POLICY IF EXISTS "Accesso aperto" ON public.%I', t);
    EXECUTE format('GRANT ALL ON public.%I TO anon, authenticated', t);
    EXECUTE format('CREATE POLICY "Accesso aperto" ON public.%I FOR ALL USING (true) WITH CHECK (true)', t);
  END LOOP;
END $$;
