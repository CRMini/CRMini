-- Cria uma linha baseline no momento da implantação; não infere transições anteriores.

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

INSERT INTO lead_status_history (
  id, lead_id, from_status, to_status, changed_at, event_order,
  disqualification_reason_snapshot
)
SELECT
  lower(hex(randomblob(4))) || '-' ||
  lower(hex(randomblob(2))) || '-4' ||
  substr(lower(hex(randomblob(2))), 2) || '-' ||
  substr('89ab', (random() & 3) + 1, 1) ||
  substr(lower(hex(randomblob(2))), 2) || '-' ||
  lower(hex(randomblob(6))),
  id,
  NULL,
  status,
  strftime('%Y-%m-%dT%H:%M:%fZ', 'now'),
  1,
  CASE WHEN status = 'Desqualificado' THEN disqualification_reason ELSE NULL END
FROM leads;
