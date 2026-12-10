-- @init-check: SELECT 1 WHERE EXISTS (SELECT 1 FROM pragma_table_info('tasks') WHERE name = 'duration_minutes') AND EXISTS (SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'tasks' AND sql LIKE '%''Agendada''%')
-- Ciclo de vida das tarefas: novos tipos de atividade, status
-- Agendada/Concluída/Cancelada e duração opcional em minutos.
-- O runner executa esta migration dentro de uma transação com foreign_keys ON.
--
-- Recriar `tasks` apagaria os vínculos filhos via ON DELETE CASCADE, então as
-- duas tabelas de vínculo são copiadas para tabelas temporárias e restauradas
-- depois que a nova tabela existir.
CREATE TEMP TABLE task_lifecycle_staging AS
SELECT id, contact_type, subject, description, scheduled_at, status, created_at, updated_at
FROM tasks;

CREATE TEMP TABLE task_links_staging AS
SELECT task_id, entity_type, entity_id
FROM task_entity_links;

CREATE TEMP TABLE task_associations_staging AS
SELECT task_id, contact_id
FROM task_contact_associations;

-- A validação de vínculo exige alvo ativo: um histórico pode apontar para uma
-- entidade desativada depois de criada a tarefa. O trigger é remontado com o
-- mesmo corpo do init.sql depois do restauro.
DROP TRIGGER IF EXISTS task_entity_links_validate_insert;

DELETE FROM task_contact_associations;
DELETE FROM task_entity_links;
DROP TABLE tasks;

CREATE TABLE tasks_new (
  id TEXT PRIMARY KEY,
  contact_type TEXT NOT NULL CHECK (contact_type IN ('Tarefa','Ligar','Reunião','Almoço','Visita','WhatsApp','email','telefone','compromisso')),
  subject TEXT NOT NULL CHECK (length(trim(subject)) > 0),
  description TEXT,
  scheduled_at TEXT NOT NULL,
  duration_minutes INTEGER CHECK (duration_minutes IS NULL OR duration_minutes > 0),
  status TEXT NOT NULL DEFAULT 'Agendada' CHECK (status IN ('Agendada','Concluída','Cancelada')),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

-- `Aberto` vira `Agendada` e `Concluído` vira `Concluída`. Valores fora dos dois
-- legados não existem (o CHECK antigo) e são mantidos como estão para falhar
-- de forma visível em vez de inventar um estado.
INSERT INTO tasks_new (
  id, contact_type, subject, description, scheduled_at, duration_minutes, status, created_at, updated_at
)
SELECT
  id, contact_type, subject, description, scheduled_at, NULL,
  CASE status
    WHEN 'Aberto' THEN 'Agendada'
    WHEN 'Concluído' THEN 'Concluída'
    ELSE status
  END,
  created_at, updated_at
FROM task_lifecycle_staging;

ALTER TABLE tasks_new RENAME TO tasks;
CREATE INDEX tasks_scheduled_at_idx ON tasks(scheduled_at);

INSERT INTO task_entity_links (task_id, entity_type, entity_id)
SELECT task_id, entity_type, entity_id
FROM task_links_staging;

INSERT INTO task_contact_associations (task_id, contact_id)
SELECT task_id, contact_id
FROM task_associations_staging;

DROP TABLE task_lifecycle_staging;
DROP TABLE task_links_staging;
DROP TABLE task_associations_staging;

CREATE TRIGGER IF NOT EXISTS task_entity_links_validate_insert
BEFORE INSERT ON task_entity_links
BEGIN
  SELECT CASE
    WHEN NEW.entity_type NOT IN ('company', 'contact', 'opportunity', 'lead')
    THEN RAISE(ABORT, 'invalid task entity type')
  END;
  SELECT CASE
    WHEN NEW.entity_type = 'company' AND NOT EXISTS (
      SELECT 1 FROM companies WHERE id = NEW.entity_id AND is_active = 1
    )
    THEN RAISE(ABORT, 'task company target is missing or inactive')
  END;
  SELECT CASE
    WHEN NEW.entity_type = 'contact' AND NOT EXISTS (
      SELECT 1 FROM contacts p
      JOIN companies c ON c.id = p.company_id
      WHERE p.id = NEW.entity_id AND p.is_active = 1 AND c.is_active = 1
    )
    THEN RAISE(ABORT, 'task contact target is missing or inactive')
  END;
  SELECT CASE
    WHEN NEW.entity_type = 'opportunity' AND NOT EXISTS (
      SELECT 1 FROM opportunities WHERE id = NEW.entity_id
    )
    THEN RAISE(ABORT, 'task opportunity target is missing')
  END;
  SELECT CASE
    WHEN NEW.entity_type = 'lead' AND NOT EXISTS (
      SELECT 1 FROM leads WHERE id = NEW.entity_id AND is_active = 1
    )
    THEN RAISE(ABORT, 'task lead target is missing or inactive')
  END;
END;
