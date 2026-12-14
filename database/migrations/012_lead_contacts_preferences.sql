-- @applied-if: SELECT 1 FROM sqlite_master WHERE name = 'lead_contacts' AND EXISTS (SELECT 1 FROM pragma_table_info('contacts') WHERE name = 'owner_name') AND EXISTS (SELECT 1 FROM pragma_table_info('contacts') WHERE name = 'do_not_send') AND EXISTS (SELECT 1 FROM pragma_table_info('contacts') WHERE name = 'address_mode')
-- Defaults conservadores: nenhum consentimento presumido, nenhum proprietário inferido.
ALTER TABLE contacts ADD COLUMN owner_name TEXT;
ALTER TABLE contacts ADD COLUMN do_not_send INTEGER NOT NULL DEFAULT 1 CHECK (do_not_send IN (0, 1));
ALTER TABLE contacts ADD COLUMN address_mode TEXT NOT NULL DEFAULT 'own' CHECK (address_mode IN ('own', 'headquarters'));

CREATE TABLE lead_contacts (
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
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX lead_contacts_lead_id_idx ON lead_contacts(lead_id);
