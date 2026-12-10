-- @init-supersedes: 007
-- @init-check: SELECT 1 WHERE EXISTS (SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'companies') AND NOT EXISTS (SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'clients') AND NOT EXISTS (SELECT 1 FROM pragma_table_info('contacts') WHERE name = 'client_id') AND NOT EXISTS (SELECT 1 FROM pragma_table_info('opportunities') WHERE name = 'client_id') AND NOT EXISTS (SELECT 1 FROM pragma_table_info('events') WHERE name = 'client_id') AND NOT EXISTS (SELECT 1 FROM pragma_table_info('tasks') WHERE name = 'client_id') AND NOT EXISTS (SELECT 1 FROM pragma_table_info('tasks') WHERE name = 'company_id') AND EXISTS (SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'task_entity_links') AND EXISTS (SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'task_contact_associations')
-- Refatora tarefas para dados próprios e vínculos polimórficos.
-- O runner executa esta migration dentro de uma transação com foreign_keys ON.
-- A tabela temporária preserva os vínculos antigos antes de descartar tasks.
CREATE TEMP TABLE task_contexts_staging AS
SELECT id, company_id, contact_id
FROM tasks;

CREATE TABLE tasks_new (
  id TEXT PRIMARY KEY,
  contact_type TEXT NOT NULL CHECK (contact_type IN ('email','telefone','compromisso')),
  subject TEXT NOT NULL CHECK (length(trim(subject)) > 0),
  description TEXT,
  scheduled_at TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'Aberto' CHECK (status IN ('Aberto','Concluído')),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

INSERT INTO tasks_new (
  id, contact_type, subject, description, scheduled_at, status, created_at, updated_at
)
SELECT
  id, contact_type, subject, description, scheduled_at, status, created_at, updated_at
FROM tasks;

DROP TABLE tasks;
ALTER TABLE tasks_new RENAME TO tasks;

-- Não é possível impor que toda tarefa tenha uma linha filha sem uma FK
-- circular/adiável. O serviço garante um vínculo por tarefa em transação.
CREATE TABLE task_entity_links (
  task_id TEXT PRIMARY KEY REFERENCES tasks(id) ON DELETE CASCADE,
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL
);

-- Compatibilidade: guarda o contato legado independentemente do contexto.
CREATE TABLE task_contact_associations (
  task_id TEXT PRIMARY KEY REFERENCES tasks(id) ON DELETE CASCADE,
  contact_id TEXT NOT NULL REFERENCES contacts(id) ON DELETE RESTRICT
);

CREATE INDEX tasks_scheduled_at_idx ON tasks(scheduled_at);
CREATE INDEX task_entity_links_entity_idx
  ON task_entity_links(entity_type, entity_id);
CREATE INDEX task_contact_associations_contact_id_idx
  ON task_contact_associations(contact_id);

-- Migra contexto principal como empresa e preserva o contato legado opcional.
-- Os triggers são criados somente após o backfill para não impedir referências
-- históricas de entidades que foram posteriormente desativadas.
INSERT INTO task_entity_links (task_id, entity_type, entity_id)
SELECT id, 'company', company_id
FROM task_contexts_staging
WHERE company_id IS NOT NULL;

INSERT INTO task_contact_associations (task_id, contact_id)
SELECT id, contact_id
FROM task_contexts_staging
WHERE contact_id IS NOT NULL;

DROP TABLE task_contexts_staging;

CREATE TRIGGER task_entity_links_validate_insert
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

CREATE TRIGGER task_entity_links_validate_update
BEFORE UPDATE ON task_entity_links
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

-- Install guards only after the legacy context and contact association have
-- been backfilled above.
CREATE TRIGGER task_contact_associations_validate_insert
BEFORE INSERT ON task_contact_associations
BEGIN
  SELECT CASE
    WHEN NOT EXISTS (
      SELECT 1
      FROM task_entity_links link
      JOIN contacts contact ON contact.id = NEW.contact_id
      WHERE link.task_id = NEW.task_id
        AND link.entity_type = 'company'
        AND link.entity_id = contact.company_id
    )
    THEN RAISE(ABORT, 'task contact association must match task company context')
  END;
END;

CREATE TRIGGER task_contact_associations_validate_update
BEFORE UPDATE ON task_contact_associations
BEGIN
  SELECT CASE
    WHEN NOT EXISTS (
      SELECT 1
      FROM task_entity_links link
      JOIN contacts contact ON contact.id = NEW.contact_id
      WHERE link.task_id = NEW.task_id
        AND link.entity_type = 'company'
        AND link.entity_id = contact.company_id
    )
    THEN RAISE(ABORT, 'task contact association must match task company context')
  END;
END;

CREATE TRIGGER task_entity_links_preserve_contact_company
BEFORE UPDATE OF entity_type, entity_id ON task_entity_links
WHEN EXISTS (
  SELECT 1
  FROM task_contact_associations association
  JOIN contacts contact ON contact.id = association.contact_id
  WHERE association.task_id = OLD.task_id
    AND (
      NEW.entity_type <> 'company'
      OR NEW.entity_id <> contact.company_id
    )
)
BEGIN
  SELECT RAISE(ABORT, 'task entity link conflicts with associated contact company');
END;

CREATE TRIGGER task_contact_preserve_association_company
BEFORE UPDATE OF company_id ON contacts
WHEN NEW.company_id <> OLD.company_id AND EXISTS (
  SELECT 1
  FROM task_contact_associations association
  LEFT JOIN task_entity_links link ON link.task_id = association.task_id
  WHERE association.contact_id = OLD.id
    AND (
      link.task_id IS NULL
      OR link.entity_type <> 'company'
      OR link.entity_id <> NEW.company_id
    )
)
BEGIN
  SELECT RAISE(ABORT, 'contact company conflicts with task association');
END;

CREATE TRIGGER task_company_block_delete
BEFORE DELETE ON companies
WHEN EXISTS (
  SELECT 1 FROM task_entity_links
  WHERE entity_type = 'company' AND entity_id = OLD.id
)
BEGIN
  SELECT RAISE(ABORT, 'company is linked to a task');
END;
CREATE TRIGGER task_company_block_id_update
BEFORE UPDATE OF id ON companies
WHEN NEW.id <> OLD.id AND EXISTS (
  SELECT 1 FROM task_entity_links
  WHERE entity_type = 'company' AND entity_id = OLD.id
)
BEGIN
  SELECT RAISE(ABORT, 'company is linked to a task');
END;

CREATE TRIGGER task_contact_block_delete
BEFORE DELETE ON contacts
WHEN EXISTS (
  SELECT 1 FROM task_entity_links
  WHERE entity_type = 'contact' AND entity_id = OLD.id
) OR EXISTS (
  SELECT 1 FROM task_contact_associations WHERE contact_id = OLD.id
)
BEGIN
  SELECT RAISE(ABORT, 'contact is linked to a task');
END;
CREATE TRIGGER task_contact_block_id_update
BEFORE UPDATE OF id ON contacts
WHEN NEW.id <> OLD.id AND (
  EXISTS (
    SELECT 1 FROM task_entity_links
    WHERE entity_type = 'contact' AND entity_id = OLD.id
  ) OR EXISTS (
    SELECT 1 FROM task_contact_associations WHERE contact_id = OLD.id
  )
)
BEGIN
  SELECT RAISE(ABORT, 'contact is linked to a task');
END;

CREATE TRIGGER task_opportunity_block_delete
BEFORE DELETE ON opportunities
WHEN EXISTS (
  SELECT 1 FROM task_entity_links
  WHERE entity_type = 'opportunity' AND entity_id = OLD.id
)
BEGIN
  SELECT RAISE(ABORT, 'opportunity is linked to a task');
END;
CREATE TRIGGER task_opportunity_block_id_update
BEFORE UPDATE OF id ON opportunities
WHEN NEW.id <> OLD.id AND EXISTS (
  SELECT 1 FROM task_entity_links
  WHERE entity_type = 'opportunity' AND entity_id = OLD.id
)
BEGIN
  SELECT RAISE(ABORT, 'opportunity is linked to a task');
END;

CREATE TRIGGER task_lead_block_delete
BEFORE DELETE ON leads
WHEN EXISTS (
  SELECT 1 FROM task_entity_links
  WHERE entity_type = 'lead' AND entity_id = OLD.id
)
BEGIN
  SELECT RAISE(ABORT, 'lead is linked to a task');
END;
CREATE TRIGGER task_lead_block_id_update
BEFORE UPDATE OF id ON leads
WHEN NEW.id <> OLD.id AND EXISTS (
  SELECT 1 FROM task_entity_links
  WHERE entity_type = 'lead' AND entity_id = OLD.id
)
BEGIN
  SELECT RAISE(ABORT, 'lead is linked to a task');
END;
