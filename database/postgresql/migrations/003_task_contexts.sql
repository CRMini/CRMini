-- @init-supersedes: 001
-- @init-check: SELECT 1 WHERE EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'companies') AND NOT EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'clients') AND NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'contacts' AND column_name = 'client_id') AND NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'opportunities' AND column_name = 'client_id') AND NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'events' AND column_name = 'client_id') AND NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'tasks' AND column_name IN ('client_id', 'company_id')) AND EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'task_entity_links') AND EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'task_contact_associations')

-- Refatora tarefas para dados próprios e vínculo polimórfico (task_entity_links)
-- mais a associação de contato legado (task_contact_associations). O runner
-- aplica init.sql depois para instalar os triggers de validação/guarda; esta
-- migration apenas preserva os vínculos antigos (empresa como contexto principal
-- e contato legado) e remove as colunas/constraints/índices antigos do tasks.
-- Pode rodar antes de leads existir: nenhuma referência à tabela leads aqui.
CREATE TABLE task_entity_links (
  task_id TEXT PRIMARY KEY REFERENCES tasks(id) ON DELETE CASCADE,
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL
);

INSERT INTO task_entity_links (task_id, entity_type, entity_id)
SELECT id, 'company', company_id
FROM tasks
WHERE company_id IS NOT NULL;

CREATE TABLE task_contact_associations (
  task_id TEXT PRIMARY KEY REFERENCES tasks(id) ON DELETE CASCADE,
  contact_id TEXT NOT NULL REFERENCES contacts(id) ON DELETE RESTRICT
);

INSERT INTO task_contact_associations (task_id, contact_id)
SELECT id, contact_id
FROM tasks
WHERE contact_id IS NOT NULL;

ALTER TABLE tasks
  DROP CONSTRAINT IF EXISTS task_contact_client_fk,
  DROP CONSTRAINT IF EXISTS task_context_check,
  DROP CONSTRAINT IF EXISTS task_contact_fk,
  DROP CONSTRAINT IF EXISTS task_lead_fk;

DROP INDEX IF EXISTS tasks_company_id_idx;
DROP INDEX IF EXISTS tasks_contact_id_idx;
DROP INDEX IF EXISTS tasks_opportunity_id_idx;
DROP INDEX IF EXISTS tasks_lead_id_idx;

ALTER TABLE tasks
  DROP COLUMN IF EXISTS company_id,
  DROP COLUMN IF EXISTS contact_id,
  DROP COLUMN IF EXISTS context_type,
  DROP COLUMN IF EXISTS opportunity_id,
  DROP COLUMN IF EXISTS lead_id;

CREATE INDEX task_entity_links_entity_idx
  ON task_entity_links(entity_type, entity_id);
CREATE INDEX task_contact_associations_contact_id_idx
  ON task_contact_associations(contact_id);
