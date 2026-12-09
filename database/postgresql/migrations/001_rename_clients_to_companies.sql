-- @applied-if: SELECT 1 WHERE EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'companies') AND NOT EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'clients') AND EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'contacts' AND column_name = 'company_id') AND EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'opportunities' AND column_name = 'company_id') AND EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'tasks' AND column_name = 'company_id') AND EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'events' AND column_name = 'company_id') AND NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'contacts' AND column_name = 'client_id') AND NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'opportunities' AND column_name = 'client_id') AND NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'tasks' AND column_name = 'client_id') AND NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'events' AND column_name = 'client_id')
-- Renomeia a entidade canônica `clients` para `companies` e a coluna
-- `client_id` para `company_id` em contacts, opportunities, tasks e events.
--
-- Preserva IDs, dados, FKs compostas e a semântica de exclusão (CASCADE dos
-- contatos; RESTRICT de oportunidades/tarefas/eventos). Os nomes das constraints
-- de FK compostas são mantidos por consistência com o SQLite (que não renomeia
-- constraints sem reconstruir a tabela); são identificadores internos e não
-- aparecem em API/UI.
--
-- Idempotente via `-- @applied-if`: o runner só adota a versão quando a
-- tabela e todas as colunas canônicas existem e os nomes legados não existem.

ALTER TABLE clients RENAME TO companies;

ALTER TABLE contacts RENAME COLUMN client_id TO company_id;
ALTER TABLE opportunities RENAME COLUMN client_id TO company_id;
ALTER TABLE tasks RENAME COLUMN client_id TO company_id;
ALTER TABLE events RENAME COLUMN client_id TO company_id;

-- Índices renomeados para refletir a entidade/coluna canônicas.
ALTER INDEX clients_company_name_idx RENAME TO companies_company_name_idx;
ALTER INDEX contacts_client_id_idx RENAME TO contacts_company_id_idx;
ALTER INDEX contacts_id_client_id_uidx RENAME TO contacts_id_company_id_uidx;
ALTER INDEX opportunities_client_id_idx RENAME TO opportunities_company_id_idx;
ALTER INDEX opportunities_id_client_id_uidx RENAME TO opportunities_id_company_id_uidx;
ALTER INDEX tasks_client_id_idx RENAME TO tasks_company_id_idx;
ALTER INDEX events_client_id_idx RENAME TO events_company_id_idx;
