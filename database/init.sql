-- Schema SQLite do CRM, aplicado automaticamente na abertura do banco local
-- (ver src/lib/db.ts). É idempotente: usa IF NOT EXISTS e pode ser reaplicado.
--
-- Convenções:
-- - IDs são UUIDs em texto gerados pela aplicação (crypto.randomUUID).
-- - Booleanos são INTEGER 0/1 (o SQLite não tem tipo booleano nativo).
-- - Valores monetários e horas são TEXT com decimal canônico (ex.: "1234.56"),
--   preservando a precisão decimal que o NUMERIC do PostgreSQL garantia.
-- - Datas civis (birthday, opened_at, expected_close_at) são TEXT "YYYY-MM-DD",
--   sem conversão de fuso.
-- - Instantes (created_at, updated_at, scheduled_at) são TEXT ISO-8601 em UTC
--   ("YYYY-MM-DDTHH:MM:SS.sssZ"), comparáveis lexicograficamente; a interface
--   apresenta no fuso America/Sao_Paulo.
-- - As chaves estrangeiras são verificadas porque cada conexão executa
--   PRAGMA foreign_keys = ON (ver src/lib/db.ts).

-- Registro das migrations já aplicadas ao banco (ver database/migrate.cjs).
CREATE TABLE IF NOT EXISTS schema_migrations (
  version TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  applied_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

-- Preferências do aplicativo em pares chave/valor (por exemplo, user_name).
CREATE TABLE IF NOT EXISTS app_settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS companies (
  id TEXT PRIMARY KEY,
  company_name TEXT NOT NULL,
  trade_name TEXT,
  tax_id TEXT,
  industry TEXT,
  segment TEXT,
  revenue_band TEXT,
  employee_band TEXT,
  website TEXT,
  phone TEXT,
  email TEXT,
  postal_code TEXT,
  street TEXT,
  street_number TEXT,
  complement TEXT,
  neighborhood TEXT,
  lead_source TEXT,
  description TEXT,
  city TEXT,
  state TEXT,
  country TEXT DEFAULT 'Brasil',
  notes TEXT,
  logo_path TEXT,
  is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS contacts (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  full_name TEXT NOT NULL,
  job_title TEXT,
  email TEXT,
  phone TEXT,
  mobile TEXT,
  birthday TEXT,
  linkedin_url TEXT,
  notes TEXT,
  street TEXT,
  street_number TEXT,
  complement TEXT,
  neighborhood TEXT,
  city TEXT,
  state TEXT,
  postal_code TEXT,
  country TEXT,
  owner_name TEXT,
  do_not_send INTEGER NOT NULL DEFAULT 1 CHECK (do_not_send IN (0, 1)),
  address_mode TEXT NOT NULL DEFAULT 'own' CHECK (address_mode IN ('own', 'headquarters')),
  is_primary INTEGER NOT NULL DEFAULT 0 CHECK (is_primary IN (0, 1)),
  is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX IF NOT EXISTS contacts_company_id_idx ON contacts(company_id);
CREATE INDEX IF NOT EXISTS companies_company_name_idx ON companies(company_name);

CREATE UNIQUE INDEX IF NOT EXISTS contacts_id_company_id_uidx ON contacts(id, company_id);

CREATE TABLE IF NOT EXISTS opportunity_options (
  id TEXT PRIMARY KEY,
  type TEXT NOT NULL CHECK (type IN ('technology', 'service_type')),
  name TEXT NOT NULL,
  UNIQUE (type, name)
);

CREATE TABLE IF NOT EXISTS opportunities (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  company_id TEXT NOT NULL REFERENCES companies(id) ON DELETE RESTRICT,
  contact_id TEXT NOT NULL,
  technology TEXT,
  value TEXT,
  currency TEXT NOT NULL DEFAULT 'BRL' CHECK (currency IN ('BRL','USD','EUR','PES')),
  service_type TEXT,
  recurring_revenue INTEGER NOT NULL DEFAULT 0 CHECK (recurring_revenue IN (0, 1)),
  resources TEXT,
  budget TEXT,
  budget_currency TEXT CHECK (budget_currency IS NULL OR budget_currency IN ('BRL','USD','EUR','PES')),
  notes TEXT,
  customer_need TEXT,
  offered_solution TEXT,
  project_hours TEXT,
  opened_at TEXT NOT NULL DEFAULT CURRENT_DATE,
  expected_close_at TEXT,
  status TEXT NOT NULL DEFAULT 'Em andamento' CHECK (status IN ('Em andamento','Desenvolvimento','Proposta','Aceite da proposta','Ganha','Perdida')),
  loss_reason TEXT CHECK (loss_reason IS NULL OR loss_reason IN ('Preço','Prazo','Tecnologia','Solução')),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  CONSTRAINT opportunity_contact_client_fk FOREIGN KEY (contact_id, company_id) REFERENCES contacts(id, company_id) ON DELETE RESTRICT,
  CONSTRAINT opportunity_loss_reason_check CHECK ((status = 'Perdida' AND loss_reason IS NOT NULL) OR (status <> 'Perdida' AND loss_reason IS NULL)),
  CONSTRAINT opportunity_nonnegative_values CHECK (
    (value IS NULL OR (value GLOB '[0-9]*' AND CAST(value AS REAL) >= 0)) AND
    (budget IS NULL OR (budget GLOB '[0-9]*' AND CAST(budget AS REAL) >= 0)) AND
    (project_hours IS NULL OR (project_hours GLOB '[0-9]*' AND CAST(project_hours AS REAL) >= 0))
  )
);
CREATE INDEX IF NOT EXISTS opportunities_company_id_idx ON opportunities(company_id);
CREATE INDEX IF NOT EXISTS opportunities_status_idx ON opportunities(status);

-- Fecha o par (oportunidade, empresa) usado pela FK composta de events.
CREATE UNIQUE INDEX IF NOT EXISTS opportunities_id_company_id_uidx ON opportunities(id, company_id);

CREATE TABLE IF NOT EXISTS tasks (
  id TEXT PRIMARY KEY,
  -- Bancos antigos mantêm a constraint original; a API só aceita tipos atuais.
  contact_type TEXT NOT NULL CHECK (contact_type IN ('Tarefa','Ligar','Reunião','Almoço','Visita','WhatsApp','email','telefone','compromisso')),
  subject TEXT NOT NULL CHECK (length(trim(subject)) > 0),
  description TEXT,
  responsible TEXT CHECK (responsible IS NULL OR length(responsible) <= 200),
  scheduled_at TEXT NOT NULL,
  duration_minutes INTEGER CHECK (duration_minutes IS NULL OR duration_minutes > 0),
  -- `Atrasada` nunca é gravada: é derivada de scheduled_at vencido na leitura.
  status TEXT NOT NULL DEFAULT 'Agendada' CHECK (status IN ('Agendada','Concluída','Cancelada')),
  status_changed_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX IF NOT EXISTS tasks_scheduled_at_idx ON tasks(scheduled_at);

-- Histórico: eventos são fatos passados do relacionamento, com vínculo opcional
-- a uma oportunidade e a um contato da mesma empresa.
CREATE TABLE IF NOT EXISTS events (
  id             TEXT PRIMARY KEY,
  company_id      TEXT NOT NULL REFERENCES companies(id) ON DELETE RESTRICT,
  opportunity_id TEXT,
  contact_id     TEXT,
  event_type     TEXT NOT NULL CHECK (event_type IN ('reuniao','ligacao','email','mensagem','nota')),
  title          TEXT NOT NULL CHECK (length(trim(title)) > 0),
  details        TEXT,
  occurred_at    TEXT NOT NULL CHECK (occurred_at GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  is_origin      INTEGER NOT NULL DEFAULT 0 CHECK (is_origin IN (0, 1)),
  is_active      INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
  created_at     TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at     TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  CONSTRAINT event_contact_client_fk FOREIGN KEY (contact_id, company_id)
    REFERENCES contacts(id, company_id) ON DELETE RESTRICT,
  CONSTRAINT event_opportunity_client_fk FOREIGN KEY (opportunity_id, company_id)
    REFERENCES opportunities(id, company_id) ON DELETE RESTRICT,
  CONSTRAINT event_origin_requires_opportunity
    CHECK (is_origin = 0 OR opportunity_id IS NOT NULL)
);

CREATE INDEX IF NOT EXISTS events_company_id_idx
  ON events(company_id, occurred_at DESC);
CREATE INDEX IF NOT EXISTS events_opportunity_id_idx
  ON events(opportunity_id, occurred_at DESC);
-- Garante no máximo um evento de origem por oportunidade.
CREATE UNIQUE INDEX IF NOT EXISTS events_origin_opportunity_uidx
  ON events(opportunity_id) WHERE is_origin = 1;

-- Tabelas de referência do Lead (listas extensíveis pelo usuário, com seed).
CREATE TABLE IF NOT EXISTS industries (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS segments (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS cities (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS countries (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS job_titles (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS lead_sources (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

-- Seeds com ids determinísticos em slug. industries e segments começam vazias
-- (a fonte não fornece seed).
INSERT OR IGNORE INTO cities (id, name) VALUES
  ('city-sao-paulo', 'São Paulo'),
  ('city-santo-andre', 'Santo André'),
  ('city-sao-bernardo-do-campo', 'São Bernardo do Campo'),
  ('city-sao-caetano-do-sul', 'São Caetano do Sul'),
  ('city-diadema', 'Diadema'),
  ('city-belo-horizonte', 'Belo Horizonte'),
  ('city-canoas', 'Canoas'),
  ('city-porto-alegre', 'Porto Alegre'),
  ('city-farroupilha', 'Farroupilha'),
  ('city-bento-goncalves', 'Bento Gonçalves'),
  ('city-itu', 'Itu');

INSERT OR IGNORE INTO countries (id, name) VALUES
  ('country-brasil', 'Brasil'),
  ('country-mexico', 'México');

INSERT OR IGNORE INTO job_titles (id, name) VALUES
  ('job-title-ceo-diretor-presidente', 'CEO (Diretor Presidente)'),
  ('job-title-coo-diretor-de-operacoes', 'COO (Diretor de Operações)'),
  ('job-title-cfo-diretor-financeiro', 'CFO (Diretor Financeiro)'),
  ('job-title-cio-diretor-de-ti', 'CIO (Diretor de TI)'),
  ('job-title-cto-diretor-de-tecnologia', 'CTO (Diretor de Tecnologia)'),
  ('job-title-ciso-diretor-de-seguranca-da-informacao', 'CISO (Diretor de Segurança da Informação)'),
  ('job-title-gerente-geral', 'Gerente Geral'),
  ('job-title-gerente-de-ti', 'Gerente de TI'),
  ('job-title-gerente-de-infraestrutura', 'Gerente de Infraestrutura'),
  ('job-title-gerente-de-sistemas', 'Gerente de Sistemas'),
  ('job-title-gerente-de-seguranca-da-informacao', 'Gerente de Segurança da Informação'),
  ('job-title-gerente-de-projetos', 'Gerente de Projetos'),
  ('job-title-gerente-financeiro', 'Gerente Financeiro'),
  ('job-title-gerente-de-compras', 'Gerente de Compras'),
  ('job-title-gerente-de-rh', 'Gerente de RH'),
  ('job-title-gerente-comercial', 'Gerente Comercial'),
  ('job-title-gerente-de-marketing', 'Gerente de Marketing'),
  ('job-title-gerente-de-operacoes', 'Gerente de Operações'),
  ('job-title-coordenador-de-ti', 'Coordenador de TI'),
  ('job-title-coordenador-de-projetos', 'Coordenador de Projetos'),
  ('job-title-coordenador-financeiro', 'Coordenador Financeiro'),
  ('job-title-coordenador-de-compras', 'Coordenador de Compras'),
  ('job-title-coordenador-de-rh', 'Coordenador de RH'),
  ('job-title-arquiteto-de-solucoes', 'Arquiteto de Soluções'),
  ('job-title-analista-de-infraestrutura', 'Analista de Infraestrutura'),
  ('job-title-analista-de-seguranca-da-informacao', 'Analista de Segurança da Informação'),
  ('job-title-analista-financeiro', 'Analista Financeiro'),
  ('job-title-analista-de-compras', 'Analista de Compras'),
  ('job-title-analista-de-rh', 'Analista de RH'),
  ('job-title-analista-de-dados', 'Analista de Dados');

INSERT OR IGNORE INTO lead_sources (id, name) VALUES
  ('lead-source-site', 'Site'),
  ('lead-source-linkedin', 'LinkedIn'),
  ('lead-source-indicacao-de-funcionario', 'Indicação de Funcionário'),
  ('lead-source-indicacao-de-clientes', 'Indicação de Clientes'),
  ('lead-source-indicacao-de-fornecedor', 'Indicação de Fornecedor'),
  ('lead-source-indicacao-microsoft', 'Indicação Microsoft'),
  ('lead-source-evento', 'Evento'),
  ('lead-source-webinar', 'Webinar'),
  ('lead-source-google-ads', 'Google Ads'),
  ('lead-source-parceiro', 'Parceiro'),
  ('lead-source-outbound', 'Outbound'),
  ('lead-source-e-mail-marketing', 'E-mail Marketing'),
  ('lead-source-outro', 'Outro');

CREATE TABLE IF NOT EXISTS leads (
  id TEXT PRIMARY KEY,
  company_name TEXT NOT NULL,
  trade_name TEXT NOT NULL,
  tax_id TEXT NOT NULL,
  industry_id TEXT NOT NULL REFERENCES industries(id) ON DELETE RESTRICT,
  segment_id TEXT NOT NULL REFERENCES segments(id) ON DELETE RESTRICT,
  revenue_band TEXT NOT NULL CHECK (revenue_band IN ('Até R$ 10 milhões', 'R$ 10 milhões a R$ 50 milhões', 'R$ 50 milhões a R$ 100 milhões', 'R$ 100 milhões a R$ 500 milhões', 'R$ 500 milhões a R$ 1 bilhão', 'Acima de R$ 1 bilhão')),
  employee_band TEXT NOT NULL CHECK (employee_band IN ('1-50', '51-200', '201-500', '501-1.000', '+1.001')),
  street TEXT NOT NULL,
  street_number TEXT NOT NULL,
  complement TEXT,
  neighborhood TEXT NOT NULL,
  city_id TEXT NOT NULL REFERENCES cities(id) ON DELETE RESTRICT,
  state TEXT NOT NULL CHECK (state IN ('AC', 'AL', 'AP', 'AM', 'BA', 'CE', 'DF', 'ES', 'GO', 'MA', 'MT', 'MS', 'MG', 'PA', 'PB', 'PR', 'PE', 'PI', 'RJ', 'RN', 'RS', 'RO', 'RR', 'SC', 'SE', 'SP', 'TO')),
  postal_code TEXT NOT NULL,
  country_id TEXT NOT NULL REFERENCES countries(id) ON DELETE RESTRICT,
  website TEXT,
  description TEXT,
  lead_source_id TEXT NOT NULL REFERENCES lead_sources(id) ON DELETE RESTRICT,
  lead_source_other TEXT,
  contact_first_name TEXT,
  contact_last_name TEXT,
  contact_same_address INTEGER CHECK (contact_same_address IN (0, 1)),
  contact_street TEXT,
  contact_street_number TEXT,
  contact_complement TEXT,
  contact_neighborhood TEXT,
  contact_city_id TEXT REFERENCES cities(id) ON DELETE RESTRICT,
  contact_state TEXT CHECK (contact_state IN ('AC', 'AL', 'AP', 'AM', 'BA', 'CE', 'DF', 'ES', 'GO', 'MA', 'MT', 'MS', 'MG', 'PA', 'PB', 'PR', 'PE', 'PI', 'RJ', 'RN', 'RS', 'RO', 'RR', 'SC', 'SE', 'SP', 'TO')),
  contact_postal_code TEXT,
  contact_country_id TEXT REFERENCES countries(id) ON DELETE RESTRICT,
  contact_email TEXT,
  contact_phone TEXT,
  contact_job_title_id TEXT REFERENCES job_titles(id) ON DELETE RESTRICT,
  desired_solution TEXT,
  identified_pain TEXT,
  priority TEXT CHECK (priority IN ('Baixa', 'Média', 'Alta', 'Urgente')),
  expected_timeframe TEXT CHECK (expected_timeframe IN ('Imediato', '3 meses', '6 meses', '12 meses', 'Sem Previsão')),
  budget TEXT,
  bant_budget TEXT CHECK (bant_budget IN ('Sim', 'Não', 'Em Definição')),
  bant_authority TEXT CHECK (bant_authority IN ('Sim', 'Influenciador', 'Usuário', 'Compras', 'Outro')),
  bant_authority_other TEXT,
  bant_need TEXT CHECK (bant_need IN ('Sim', 'Parcial', 'Não')),
  bant_timing TEXT CHECK (bant_timing IN ('Curto', 'Médio', 'Longo')),
  contact_history TEXT,
  communication_type TEXT CHECK (communication_type IN ('Ligação', 'E-mail', 'WhatsApp', 'Reunião', 'Demonstração')),
  next_interaction_date TEXT,
  next_interaction_time TEXT,
  status TEXT NOT NULL DEFAULT 'Novo' CHECK (status IN ('Novo', 'Em contato', 'Qualificando', 'Qualificado', 'Reunião agendada', 'Desqualificado')),
  disqualification_reason TEXT CHECK (disqualification_reason IS NULL OR disqualification_reason IN ('Orçamento', 'Prazo', 'Sem Resposta', 'Fechado com o Concorrente', 'Optou por Solução Interna', 'Sem Capacidade de Entrega', 'Dados Inválidos')),
  opportunity_id TEXT REFERENCES opportunities(id) ON DELETE RESTRICT,
  converted_at TEXT,
  is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  CONSTRAINT lead_disqualification_reason_check CHECK ((status = 'Desqualificado' AND disqualification_reason IS NOT NULL) OR (status <> 'Desqualificado' AND disqualification_reason IS NULL)),
  CONSTRAINT lead_conversion_biconditional CHECK ((status = 'Qualificado') = (opportunity_id IS NOT NULL AND converted_at IS NOT NULL)),
  CONSTRAINT lead_budget_nonnegative CHECK (budget IS NULL OR (budget GLOB '[0-9]*' AND CAST(budget AS REAL) >= 0))
);

CREATE INDEX IF NOT EXISTS leads_status_idx ON leads(status);
CREATE INDEX IF NOT EXISTS leads_company_name_idx ON leads(company_name);
CREATE INDEX IF NOT EXISTS leads_updated_at_idx ON leads(updated_at);
-- Cada oportunidade é vinculada a no máximo um lead (apenas quando não nula).
CREATE UNIQUE INDEX IF NOT EXISTS leads_opportunity_id_uidx ON leads(opportunity_id) WHERE opportunity_id IS NOT NULL;

-- Contatos exclusivos do lead: não reutiliza company_id nem cria empresa fictícia.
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
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS lead_contacts_lead_id_idx ON lead_contacts(lead_id);

-- Linha baseline no cadastro; eventos seguintes registram cada transição.
-- Em bancos existentes, a migration 008 registra somente o status corrente no
-- instante da implantação, sem inferir fases anteriores.
CREATE TABLE IF NOT EXISTS lead_status_history (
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
CREATE INDEX IF NOT EXISTS lead_status_history_timeline_idx
  ON lead_status_history(lead_id, changed_at, event_order);

-- A tarefa contém apenas seus próprios dados. O serviço cria exatamente um
-- vínculo de entidade na mesma transação; SQLite não pode exigir esse filho
-- sem uma FK circular/adiável. A associação de contato mantém o contato legado
-- opcionalmente e não é o contexto principal da tarefa.
CREATE TABLE IF NOT EXISTS task_entity_links (
  task_id TEXT PRIMARY KEY REFERENCES tasks(id) ON DELETE CASCADE,
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS task_contact_associations (
  task_id TEXT PRIMARY KEY REFERENCES tasks(id) ON DELETE CASCADE,
  contact_id TEXT NOT NULL REFERENCES contacts(id) ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS task_entity_links_entity_idx
  ON task_entity_links(entity_type, entity_id);
CREATE INDEX IF NOT EXISTS task_contact_associations_contact_id_idx
  ON task_contact_associations(contact_id);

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

CREATE TRIGGER IF NOT EXISTS task_entity_links_validate_update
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

-- A legacy contact association is valid only for a company-context task whose
-- company matches the contact's company. A company task may still have no
-- contact association.
CREATE TRIGGER IF NOT EXISTS task_contact_associations_validate_insert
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

CREATE TRIGGER IF NOT EXISTS task_contact_associations_validate_update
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

CREATE TRIGGER IF NOT EXISTS task_entity_links_preserve_contact_company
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

CREATE TRIGGER IF NOT EXISTS task_contact_preserve_association_company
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

CREATE TRIGGER IF NOT EXISTS task_company_block_delete
BEFORE DELETE ON companies
WHEN EXISTS (
  SELECT 1 FROM task_entity_links
  WHERE entity_type = 'company' AND entity_id = OLD.id
)
BEGIN
  SELECT RAISE(ABORT, 'company is linked to a task');
END;
CREATE TRIGGER IF NOT EXISTS task_company_block_id_update
BEFORE UPDATE OF id ON companies
WHEN NEW.id <> OLD.id AND EXISTS (
  SELECT 1 FROM task_entity_links
  WHERE entity_type = 'company' AND entity_id = OLD.id
)
BEGIN
  SELECT RAISE(ABORT, 'company is linked to a task');
END;

CREATE TRIGGER IF NOT EXISTS task_contact_block_delete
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
CREATE TRIGGER IF NOT EXISTS task_contact_block_id_update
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

CREATE TRIGGER IF NOT EXISTS task_opportunity_block_delete
BEFORE DELETE ON opportunities
WHEN EXISTS (
  SELECT 1 FROM task_entity_links
  WHERE entity_type = 'opportunity' AND entity_id = OLD.id
)
BEGIN
  SELECT RAISE(ABORT, 'opportunity is linked to a task');
END;
CREATE TRIGGER IF NOT EXISTS task_opportunity_block_id_update
BEFORE UPDATE OF id ON opportunities
WHEN NEW.id <> OLD.id AND EXISTS (
  SELECT 1 FROM task_entity_links
  WHERE entity_type = 'opportunity' AND entity_id = OLD.id
)
BEGIN
  SELECT RAISE(ABORT, 'opportunity is linked to a task');
END;

CREATE TRIGGER IF NOT EXISTS task_lead_block_delete
BEFORE DELETE ON leads
WHEN EXISTS (
  SELECT 1 FROM task_entity_links
  WHERE entity_type = 'lead' AND entity_id = OLD.id
)
BEGIN
  SELECT RAISE(ABORT, 'lead is linked to a task');
END;
CREATE TRIGGER IF NOT EXISTS task_lead_block_id_update
BEFORE UPDATE OF id ON leads
WHEN NEW.id <> OLD.id AND EXISTS (
  SELECT 1 FROM task_entity_links
  WHERE entity_type = 'lead' AND entity_id = OLD.id
)
BEGIN
  SELECT RAISE(ABORT, 'lead is linked to a task');
END;
