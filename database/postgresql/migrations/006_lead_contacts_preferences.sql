-- @applied-if: SELECT 1 WHERE EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'lead_contacts') AND EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'contacts' AND column_name = 'owner_name') AND EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'contacts' AND column_name = 'do_not_send') AND EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'contacts' AND column_name = 'address_mode')
-- @init-check: SELECT 1 WHERE EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'contacts' AND column_name = 'owner_name') AND EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'contacts' AND column_name = 'do_not_send') AND EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'contacts' AND column_name = 'address_mode') AND EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'lead_contacts')
ALTER TABLE contacts ADD COLUMN IF NOT EXISTS owner_name TEXT;
ALTER TABLE contacts ADD COLUMN IF NOT EXISTS do_not_send INTEGER NOT NULL DEFAULT 1 CHECK (do_not_send IN (0, 1));
ALTER TABLE contacts ADD COLUMN IF NOT EXISTS address_mode TEXT NOT NULL DEFAULT 'own' CHECK (address_mode IN ('own', 'headquarters'));
-- O init.sql cria leads e lead_contacts quando o banco legado ainda não tem leads.
DO $migration$
BEGIN
  IF to_regclass('public.leads') IS NOT NULL THEN
    CREATE TABLE IF NOT EXISTS lead_contacts (
      id TEXT PRIMARY KEY,
      lead_id TEXT NOT NULL REFERENCES leads(id) ON DELETE RESTRICT,
      full_name TEXT NOT NULL,
      job_title TEXT, email TEXT, phone TEXT, mobile TEXT, birthday TEXT,
      linkedin_url TEXT, notes TEXT,
      street TEXT, street_number TEXT, complement TEXT, neighborhood TEXT,
      city TEXT, state TEXT, postal_code TEXT, country TEXT,
      owner_name TEXT,
      do_not_send INTEGER NOT NULL DEFAULT 1 CHECK (do_not_send IN (0, 1)),
      address_mode TEXT NOT NULL DEFAULT 'headquarters' CHECK (address_mode IN ('own', 'headquarters')),
      is_primary INTEGER NOT NULL DEFAULT 0 CHECK (is_primary IN (0, 1)),
      is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
      created_at TEXT NOT NULL DEFAULT to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
      updated_at TEXT NOT NULL DEFAULT to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
    );
    CREATE INDEX IF NOT EXISTS lead_contacts_lead_id_idx ON lead_contacts(lead_id);
  END IF;
END $migration$;
