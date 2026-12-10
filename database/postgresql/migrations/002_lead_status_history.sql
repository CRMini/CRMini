-- Cria uma linha baseline no momento da implantação; não infere transições anteriores.

DO $migration$
BEGIN
  -- Em bancos criados antes de Leads, o init.sql aplicado ao final do runner
  -- criará leads e lead_status_history vazias. Não há baseline para migrar.
  IF to_regclass('public.leads') IS NOT NULL THEN
    CREATE TABLE lead_status_history (
      id TEXT PRIMARY KEY,
      lead_id TEXT NOT NULL REFERENCES leads(id) ON DELETE CASCADE,
      from_status TEXT CHECK (from_status IS NULL OR from_status IN ('Novo', 'Em contato', 'Qualificando', 'Qualificado', 'Reunião agendada', 'Desqualificado')),
      to_status TEXT NOT NULL CHECK (to_status IN ('Novo', 'Em contato', 'Qualificando', 'Qualificado', 'Reunião agendada', 'Desqualificado')),
      changed_at TEXT NOT NULL,
      event_order INTEGER NOT NULL CHECK (event_order > 0),
      disqualification_reason_snapshot TEXT CHECK (
        disqualification_reason_snapshot IS NULL OR
        to_status = 'Desqualificado' OR
        (from_status = 'Desqualificado' AND to_status = 'Qualificado')
      ),
      CHECK (
        to_status <> 'Desqualificado' OR disqualification_reason_snapshot IS NOT NULL
      ),
      CHECK (
        from_status IS NULL OR from_status <> 'Desqualificado' OR
        to_status <> 'Qualificado' OR disqualification_reason_snapshot IS NOT NULL
      ),
      UNIQUE (lead_id, event_order)
    );

    CREATE INDEX lead_status_history_timeline_idx
      ON lead_status_history(lead_id, changed_at, event_order);

    WITH lead_uuid_hashes AS (
      SELECT
        id,
        status,
        disqualification_reason,
        md5(random()::text || clock_timestamp()::text || id || random()::text) AS uuid_hex
      FROM leads
    )
    INSERT INTO lead_status_history (
      id, lead_id, from_status, to_status, changed_at, event_order,
      disqualification_reason_snapshot
    )
    SELECT
      substr(uuid_hex, 1, 8) || '-' ||
      substr(uuid_hex, 9, 4) || '-4' ||
      substr(uuid_hex, 14, 3) || '-' ||
      substr('89ab', (get_byte(decode(substr(uuid_hex, 17, 2), 'hex'), 0) & 3) + 1, 1) ||
      substr(uuid_hex, 18, 3) || '-' ||
      substr(uuid_hex, 21, 12),
      id,
      NULL,
      status,
      to_char(clock_timestamp() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
      1,
      CASE WHEN status = 'Desqualificado' THEN disqualification_reason ELSE NULL END
    FROM lead_uuid_hashes;
  ELSIF to_regclass('public.lead_status_history') IS NOT NULL THEN
    RAISE EXCEPTION
      'lead_status_history exists before leads; reconcile the schema before running migrations';
  END IF;
END;
$migration$;
