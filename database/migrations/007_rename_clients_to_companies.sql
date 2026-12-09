-- @applied-if: SELECT 1 WHERE EXISTS (SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'companies') AND NOT EXISTS (SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'clients') AND EXISTS (SELECT 1 FROM pragma_table_info('contacts') WHERE name = 'company_id') AND EXISTS (SELECT 1 FROM pragma_table_info('opportunities') WHERE name = 'company_id') AND EXISTS (SELECT 1 FROM pragma_table_info('tasks') WHERE name = 'company_id') AND EXISTS (SELECT 1 FROM pragma_table_info('events') WHERE name = 'company_id') AND NOT EXISTS (SELECT 1 FROM pragma_table_info('contacts') WHERE name = 'client_id') AND NOT EXISTS (SELECT 1 FROM pragma_table_info('opportunities') WHERE name = 'client_id') AND NOT EXISTS (SELECT 1 FROM pragma_table_info('tasks') WHERE name = 'client_id') AND NOT EXISTS (SELECT 1 FROM pragma_table_info('events') WHERE name = 'client_id')
-- Renomeia a entidade canônica `clients` para `companies` e a coluna
-- `client_id` para `company_id` em contacts, opportunities, tasks e events.
--
-- Preserva IDs, dados, FKs compostas e a semântica de exclusão (CASCADE dos
-- contatos; RESTRICT de oportunidades/tarefas/eventos). A renomeação de tabela
-- (`ALTER TABLE ... RENAME TO`) e de coluna (`RENAME COLUMN`) propaga as
-- referências de FK automaticamente; os índices são recriados com nomes
-- canônicos. Os nomes das constraints de FK compostas são mantidos (o SQLite
-- não renomeia constraints sem reconstruir a tabela); são identificadores
-- internos e não aparecem em API/UI.
--
-- Executado dentro da transação controlada pelo runner (database/migrate.cjs),
-- com PRAGMA foreign_keys = ON. Sem BEGIN/COMMIT/ROLLBACK/PRAGMA.

ALTER TABLE clients RENAME TO companies;

ALTER TABLE contacts RENAME COLUMN client_id TO company_id;
ALTER TABLE opportunities RENAME COLUMN client_id TO company_id;
ALTER TABLE tasks RENAME COLUMN client_id TO company_id;
ALTER TABLE events RENAME COLUMN client_id TO company_id;

-- Índices renomeados para refletir a entidade/coluna canônicas.
DROP INDEX clients_company_name_idx;
CREATE INDEX companies_company_name_idx ON companies(company_name);

DROP INDEX contacts_client_id_idx;
CREATE INDEX contacts_company_id_idx ON contacts(company_id);

DROP INDEX contacts_id_client_id_uidx;
CREATE UNIQUE INDEX contacts_id_company_id_uidx ON contacts(id, company_id);

DROP INDEX opportunities_client_id_idx;
CREATE INDEX opportunities_company_id_idx ON opportunities(company_id);

DROP INDEX opportunities_id_client_id_uidx;
CREATE UNIQUE INDEX opportunities_id_company_id_uidx ON opportunities(id, company_id);

DROP INDEX tasks_client_id_idx;
CREATE INDEX tasks_company_id_idx ON tasks(company_id);

DROP INDEX events_client_id_idx;
CREATE INDEX events_company_id_idx ON events(company_id, occurred_at DESC);
