-- Tabelle per l'arrivo quotidiano delle spese da Revolut.
-- Da eseguire nel SQL Editor DOPO restrict_to_owner.sql. Non tocca le tabelle esistenti e si può rieseguire.

DO $$
DECLARE
  owner_id uuid;
BEGIN
  IF (SELECT count(*) FROM auth.users) <> 1 THEN
    RAISE EXCEPTION 'Serve esattamente un utente in Authentication > Users, trovati: %',
      (SELECT count(*) FROM auth.users);
  END IF;
  SELECT id INTO owner_id FROM auth.users;

  -- Una sola riga: il collegamento con la banca
  CREATE TABLE IF NOT EXISTS public.revolut_connection (
    id int PRIMARY KEY DEFAULT 1 CHECK (id = 1),
    enabled boolean NOT NULL DEFAULT false, -- true dopo che l'utente ha approvato il primo elenco
    session_id text,
    accounts jsonb NOT NULL DEFAULT '[]',
    valid_until timestamptz,
    auth_state text,
    auth_started_at timestamptz,
    last_sync_at timestamptz,
    last_imported int,
    last_error text
  );
  INSERT INTO public.revolut_connection (id) VALUES (1) ON CONFLICT DO NOTHING;

  -- Un movimento già valutato non viene più riproposto, nemmeno se la spesa viene cancellata dall'app
  CREATE TABLE IF NOT EXISTS public.revolut_movements (
    id text PRIMARY KEY, -- uguale a transactions.revolut_id
    status text NOT NULL CHECK (status IN ('imported', 'duplicate', 'doubtful')),
    transaction_id uuid REFERENCES public.transactions(id) ON DELETE SET NULL, -- spesa già presente a cui corrisponde
    payload jsonb NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now()
  );

  ALTER TABLE public.revolut_connection ENABLE ROW LEVEL SECURITY;
  ALTER TABLE public.revolut_movements ENABLE ROW LEVEL SECURITY;
  REVOKE ALL ON public.revolut_connection, public.revolut_movements FROM anon, authenticated;
  -- L'app legge lo stato e risolve i casi dubbi; il resto lo scrive solo il server
  GRANT SELECT (id, enabled, valid_until, last_sync_at, last_imported, last_error) ON public.revolut_connection TO authenticated;
  GRANT SELECT, UPDATE ON public.revolut_movements TO authenticated;
  GRANT ALL ON public.revolut_connection, public.revolut_movements TO service_role;

  DROP POLICY IF EXISTS "Solo proprietario" ON public.revolut_connection;
  DROP POLICY IF EXISTS "Solo proprietario" ON public.revolut_movements;
  EXECUTE format('CREATE POLICY "Solo proprietario" ON public.revolut_connection FOR SELECT TO authenticated '
    'USING ((SELECT auth.uid()) = %L::uuid)', owner_id);
  EXECUTE format('CREATE POLICY "Solo proprietario" ON public.revolut_movements FOR ALL TO authenticated '
    'USING ((SELECT auth.uid()) = %L::uuid) WITH CHECK ((SELECT auth.uid()) = %L::uuid)', owner_id, owner_id);
END $$;
