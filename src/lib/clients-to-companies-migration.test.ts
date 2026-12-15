import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const require = createRequire(import.meta.url);
const migrations = require("../../database/migrate.cjs") as {
  migrateDatabase: (
    db: import("better-sqlite3").Database,
    options: {
      databasePath?: string;
      migrationsDir?: string;
      schemaFile?: string;
      onBackup?: (backupPath: string) => void;
    },
  ) => {
    isNew: boolean;
    applied: string[];
    adopted: string[];
    backupPath: string | null;
  };
};
const { migrateDatabase } = migrations;
const Database = require("better-sqlite3") as typeof import("better-sqlite3");
const paths = require("../../database/sqlite-paths.cjs") as {
  validateDatabase: (filename: string) => "new" | "crm";
};

const MIGRATIONS_DIR = path.join(process.cwd(), "database", "migrations");
const SCHEMA_FILE = path.join(process.cwd(), "database", "init.sql");

type SqliteDatabase = import("better-sqlite3").Database;

let root: string;

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "crm-rename-test-"));
});

afterEach(() => {
  fs.rmSync(root, { recursive: true, force: true });
});

/**
 * Schema legado (pré-007) reduzido, mas fiel à estrutura que as migrations
 * 007/008 consomem: tabelas com `client_id`, FKs compostas e índices que 007
 * renomeia, além da tabela `leads` criada pela migration 004.
 */
function legacySchemaSql(): string {
  return `
    CREATE TABLE clients (
      id TEXT PRIMARY KEY,
      company_name TEXT NOT NULL,
      trade_name TEXT,
      is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
      created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
      updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
    );
    CREATE INDEX clients_company_name_idx ON clients(company_name);

    CREATE TABLE contacts (
      id TEXT PRIMARY KEY,
      client_id TEXT NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
      full_name TEXT NOT NULL,
      is_primary INTEGER NOT NULL DEFAULT 0 CHECK (is_primary IN (0, 1)),
      is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1))
    );
    CREATE INDEX contacts_client_id_idx ON contacts(client_id);
    CREATE UNIQUE INDEX contacts_id_client_id_uidx ON contacts(id, client_id);

    CREATE TABLE opportunities (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      client_id TEXT NOT NULL REFERENCES clients(id) ON DELETE RESTRICT,
      contact_id TEXT NOT NULL,
      status TEXT NOT NULL,
      CONSTRAINT opportunity_contact_client_fk FOREIGN KEY (contact_id, client_id)
        REFERENCES contacts(id, client_id) ON DELETE RESTRICT
    );
    CREATE INDEX opportunities_client_id_idx ON opportunities(client_id);
    CREATE INDEX opportunities_status_idx ON opportunities(status);
    CREATE UNIQUE INDEX opportunities_id_client_id_uidx ON opportunities(id, client_id);

    CREATE TABLE tasks (
      id TEXT PRIMARY KEY,
      contact_type TEXT NOT NULL,
      subject TEXT NOT NULL,
      description TEXT,
      scheduled_at TEXT NOT NULL,
      status TEXT NOT NULL,
      client_id TEXT NOT NULL REFERENCES clients(id) ON DELETE RESTRICT,
      contact_id TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT '2026-01-01T00:00:00.000Z',
      updated_at TEXT NOT NULL DEFAULT '2026-01-01T00:00:00.000Z',
      CONSTRAINT task_contact_client_fk FOREIGN KEY (contact_id, client_id)
        REFERENCES contacts(id, client_id) ON DELETE RESTRICT
    );
    CREATE INDEX tasks_scheduled_at_idx ON tasks(scheduled_at);
    CREATE INDEX tasks_client_id_idx ON tasks(client_id);

    CREATE TABLE events (
      id TEXT PRIMARY KEY,
      client_id TEXT NOT NULL REFERENCES clients(id) ON DELETE RESTRICT,
      opportunity_id TEXT,
      contact_id TEXT,
      event_type TEXT NOT NULL,
      title TEXT NOT NULL,
      occurred_at TEXT NOT NULL,
      is_origin INTEGER NOT NULL DEFAULT 0 CHECK (is_origin IN (0, 1)),
      CONSTRAINT event_contact_client_fk FOREIGN KEY (contact_id, client_id)
        REFERENCES contacts(id, client_id) ON DELETE RESTRICT,
      CONSTRAINT event_opportunity_client_fk FOREIGN KEY (opportunity_id, client_id)
        REFERENCES opportunities(id, client_id) ON DELETE RESTRICT
    );
    CREATE INDEX events_client_id_idx ON events(client_id, occurred_at DESC);
    CREATE INDEX events_opportunity_id_idx ON events(opportunity_id, occurred_at DESC);
    CREATE UNIQUE INDEX events_origin_opportunity_uidx
      ON events(opportunity_id) WHERE is_origin = 1;

    -- Estrutura mínima criada pela migration 004 que a 008 consulta para
    -- registrar o status atual de cada lead como baseline. As demais colunas
    -- atendem aos índices aplicados quando o schema atual é reconciliado.
    CREATE TABLE leads (
      id TEXT PRIMARY KEY,
      company_name TEXT NOT NULL,
      status TEXT NOT NULL,
      disqualification_reason TEXT,
      updated_at TEXT,
      opportunity_id TEXT,
      is_active INTEGER NOT NULL DEFAULT 1
    );

    CREATE TABLE schema_migrations (
      version TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      applied_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
    );
    INSERT INTO schema_migrations (version, name) VALUES
      ('001','contacts_soft_delete'), ('002','app_settings'), ('003','events'),
      ('004','leads'), ('005','contacts_address'), ('006','clients_lead_fields');
  `;
}

function seedLegacyData(): string {
  return `
    INSERT INTO clients (id, company_name, trade_name) VALUES
      ('11111111-1111-4111-8111-111111111111', 'Aurora Tecnologia e Dados Ltda.', 'Aurora Tech'),
      ('22222222-2222-4222-8222-222222222222', 'Verde Vivo Produtos Naturais S.A.', 'Verde Vivo');
    INSERT INTO contacts (id, client_id, full_name, is_primary) VALUES
      ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1', '11111111-1111-4111-8111-111111111111', 'Mariana Costa', 1),
      ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1', '22222222-2222-4222-8222-222222222222', 'Camila Oliveira', 1);
    INSERT INTO opportunities (id, name, client_id, contact_id, status) VALUES
      ('dddddddd-dddd-4ddd-8ddd-ddddddddddd1', 'Integração de dados', '11111111-1111-4111-8111-111111111111', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1', 'Proposta');
    INSERT INTO tasks (id, contact_type, subject, scheduled_at, status, client_id, contact_id) VALUES
      ('tttttttt-tttt-4ttt-8ttt-tttttttttttt', 'email', 'Enviar proposta', '2026-02-01T10:00:00.000Z', 'Aberto', '11111111-1111-4111-8111-111111111111', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1');
    INSERT INTO events (id, client_id, opportunity_id, contact_id, event_type, title, occurred_at) VALUES
      ('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee', '11111111-1111-4111-8111-111111111111', 'dddddddd-dddd-4ddd-8ddd-ddddddddddd1', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1', 'nota', 'Primeiro contato', '2026-01-15');
    INSERT INTO leads (id, company_name, status, disqualification_reason) VALUES
      ('ffffffff-ffff-4fff-8fff-ffffffffffff', 'Empresa de teste', 'Em contato', NULL),
      ('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee', 'Empresa desqualificada de teste', 'Desqualificado', 'Prazo');
  `;
}

function createLegacyDb(file: string): SqliteDatabase {
  const db = new Database(file);
  db.pragma("foreign_keys = ON");
  db.exec(legacySchemaSql());
  db.exec(seedLegacyData());
  return db;
}

function tableExists(db: SqliteDatabase, table: string): boolean {
  return Boolean(
    db
      .prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?")
      .get(table),
  );
}

function columnExists(
  db: SqliteDatabase,
  table: string,
  column: string,
): boolean {
  return Boolean(
    db.prepare("SELECT 1 FROM pragma_table_info(?) WHERE name = ?").get(
      table,
      column,
    ),
  );
}

function indexExists(db: SqliteDatabase, name: string): boolean {
  return Boolean(
    db
      .prepare("SELECT 1 FROM sqlite_master WHERE type = 'index' AND name = ?")
      .get(name),
  );
}

function recordedVersions(db: SqliteDatabase): string[] {
  return db
    .prepare("SELECT version FROM schema_migrations ORDER BY version")
    .all()
    .map((row) => (row as { version: string }).version);
}

function runMigration(db: SqliteDatabase, databasePath: string) {
  return migrateDatabase(db, {
    databasePath,
    migrationsDir: MIGRATIONS_DIR,
    schemaFile: SCHEMA_FILE,
  });
}

describe("migrations 007/008 renomeiam clientes e registram histórico (SQLite)", () => {
  it("renomeia tabela/colunas, preserva dados, FKs e renomeia índices", () => {
    const file = path.join(root, "crm.sqlite");
    const db = createLegacyDb(file);

    const summary = runMigration(db, file);

    expect(summary.isNew).toBe(false);
    expect(summary.applied).toEqual(["007", "008", "009", "010", "011", "012", "013", "014", "015", "016"]);

    // Tabela/colunas canônicas.
    expect(tableExists(db, "companies")).toBe(true);
    expect(tableExists(db, "clients")).toBe(false);
    for (const table of ["contacts", "opportunities", "events"]) {
      expect(columnExists(db, table, "company_id")).toBe(true);
      expect(columnExists(db, table, "client_id")).toBe(false);
    }
    expect(columnExists(db, "tasks", "company_id")).toBe(false);
    expect(columnExists(db, "tasks", "contact_id")).toBe(false);

    // Dados preservados (IDs e valores).
    const companies = db
      .prepare("SELECT id, company_name FROM companies ORDER BY company_name")
      .all() as Array<{ id: string; company_name: string }>;
    expect(companies).toEqual([
      {
        id: "11111111-1111-4111-8111-111111111111",
        company_name: "Aurora Tecnologia e Dados Ltda.",
      },
      {
        id: "22222222-2222-4222-8222-222222222222",
        company_name: "Verde Vivo Produtos Naturais S.A.",
      },
    ]);

    const contact = db
      .prepare(
        "SELECT id, company_id, full_name FROM contacts WHERE id = ?",
      )
      .get("aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1") as {
      id: string;
      company_id: string;
      full_name: string;
    };
    expect(contact).toEqual({
      id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1",
      company_id: "11111111-1111-4111-8111-111111111111",
      full_name: "Mariana Costa",
    });

    const opportunity = db
      .prepare(
        "SELECT id, name, company_id, contact_id FROM opportunities WHERE id = ?",
      )
      .get("dddddddd-dddd-4ddd-8ddd-ddddddddddd1") as Record<string, string>;
    expect(opportunity.name).toBe("Integração de dados");
    expect(opportunity.company_id).toBe("11111111-1111-4111-8111-111111111111");
    expect(opportunity.contact_id).toBe("aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1");

    const task = db
      .prepare("SELECT subject FROM tasks WHERE id = ?")
      .get("tttttttt-tttt-4ttt-8ttt-tttttttttttt") as Record<string, string>;
    expect(task.subject).toBe("Enviar proposta");
    expect(
      db
        .prepare(
          "SELECT entity_type, entity_id FROM task_entity_links WHERE task_id = ?",
        )
        .get("tttttttt-tttt-4ttt-8ttt-tttttttttttt"),
    ).toEqual({
      entity_type: "company",
      entity_id: "11111111-1111-4111-8111-111111111111",
    });
    expect(
      db
        .prepare(
          "SELECT contact_id FROM task_contact_associations WHERE task_id = ?",
        )
        .get("tttttttt-tttt-4ttt-8ttt-tttttttttttt"),
    ).toEqual({ contact_id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1" });

    const event = db
      .prepare("SELECT title, company_id, opportunity_id FROM events WHERE id = ?")
      .get("eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee") as Record<string, string>;
    expect(event.title).toBe("Primeiro contato");
    expect(event.company_id).toBe("11111111-1111-4111-8111-111111111111");
    expect(event.opportunity_id).toBe("dddddddd-dddd-4ddd-8ddd-ddddddddddd1");

    // Índices renomeados (canônicos) e antigos removidos.
    for (const name of [
      "companies_company_name_idx",
      "contacts_company_id_idx",
      "contacts_id_company_id_uidx",
      "opportunities_company_id_idx",
      "opportunities_id_company_id_uidx",
      "tasks_scheduled_at_idx",
      "task_entity_links_entity_idx",
      "task_contact_associations_contact_id_idx",
      "events_company_id_idx",
    ]) {
      expect(indexExists(db, name)).toBe(true);
    }
    for (const name of [
      "clients_company_name_idx",
      "contacts_client_id_idx",
      "contacts_id_client_id_uidx",
      "opportunities_client_id_idx",
      "opportunities_id_client_id_uidx",
      "events_client_id_idx",
    ]) {
      expect(indexExists(db, name)).toBe(false);
    }

    // Sem violações de FK após a renomeação.
    expect(db.pragma("foreign_key_check")).toEqual([]);

    expect(tableExists(db, "lead_status_history")).toBe(true);
    expect(
      db
        .prepare(
          "SELECT lead_id, from_status, to_status, event_order, disqualification_reason_snapshot FROM lead_status_history ORDER BY lead_id",
        )
        .all(),
    ).toEqual([
      {
        lead_id: "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee",
        from_status: null,
        to_status: "Desqualificado",
        event_order: 1,
        disqualification_reason_snapshot: "Prazo",
      },
      {
        lead_id: "ffffffff-ffff-4fff-8fff-ffffffffffff",
        from_status: null,
        to_status: "Em contato",
        event_order: 1,
        disqualification_reason_snapshot: null,
      },
    ]);

    // FK composta continua impondo a associação contato/empresa.
    db.exec(
      "INSERT INTO contacts (id, company_id, full_name) VALUES ('cccccccc-cccc-4ccc-8ccc-ccccccccccc1', '11111111-1111-4111-8111-111111111111', 'Outro Contato')",
    );
    expect(() =>
      db.exec(
        "INSERT INTO opportunities (id, name, company_id, contact_id, status) VALUES ('o-invalida', 'Inválida', '11111111-1111-4111-8111-111111111111', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1', 'Em andamento')",
      ),
    ).toThrow(/FOREIGN KEY/i);

    expect(recordedVersions(db)).toEqual([
      "001",
      "002",
      "003",
      "004",
      "005",
      "006",
      "007",
      "008",
      "009",
      "010",
      "011",
      "012",
      "013",
      "014",
      "015",
      "016",
    ]);
    db.close();
  });

  it("é idempotente: segunda execução não altera nem recria nada", () => {
    const file = path.join(root, "crm.sqlite");
    const db = createLegacyDb(file);

    runMigration(db, file);
    const second = runMigration(db, file);

    expect(second).toEqual({
      isNew: false,
      applied: [],
      adopted: [],
      backupPath: null,
    });
    expect(tableExists(db, "companies")).toBe(true);
    expect(
      db.prepare("SELECT COUNT(*) AS total FROM schema_migrations").get(),
    ).toEqual({ total: 16 });
    expect(tableExists(db, "lead_status_history")).toBe(true);
    expect(db.pragma("foreign_key_check")).toEqual([]);
    db.close();
  });

  it("faz rollback completo quando o DDL falha no meio", () => {
    const file = path.join(root, "crm.sqlite");
    // Schema legado sem o índice `clients_company_name_idx`, para que o
    // `DROP INDEX` da 007 falhe após os ALTER TABLE/COLUMN já terem rodado.
    const db = new Database(file);
    db.pragma("foreign_keys = ON");
    db.exec(legacySchemaSql().replace("CREATE INDEX clients_company_name_idx ON clients(company_name);", ""));
    db.exec(seedLegacyData());

    expect(() => runMigration(db, file)).toThrow(/migration 007/);

    // Tudo desfeito: nada de companies, coluna ainda client_id, versão não
    // registrada.
    expect(tableExists(db, "companies")).toBe(false);
    expect(tableExists(db, "clients")).toBe(true);
    expect(columnExists(db, "contacts", "client_id")).toBe(true);
    expect(columnExists(db, "contacts", "company_id")).toBe(false);
    expect(recordedVersions(db)).toEqual([
      "001",
      "002",
      "003",
      "004",
      "005",
      "006",
    ]);
    db.close();
  });
});

describe("validateDatabase aceita schema legado e novo", () => {
  function writeTables(file: string, rootTable: string) {
    const db = new Database(file);
    db.exec(
      `CREATE TABLE ${rootTable} (id TEXT PRIMARY KEY);` +
        "CREATE TABLE contacts (id TEXT PRIMARY KEY);" +
        "CREATE TABLE opportunities (id TEXT PRIMARY KEY);" +
        "CREATE TABLE tasks (id TEXT PRIMARY KEY);",
    );
    db.close();
  }

  it("reconhece banco novo com companies", () => {
    const file = path.join(root, "novo.sqlite");
    writeTables(file, "companies");
    expect(paths.validateDatabase(file)).toBe("crm");
  });

  it("reconhece banco legado com clients", () => {
    const file = path.join(root, "legado.sqlite");
    writeTables(file, "clients");
    expect(paths.validateDatabase(file)).toBe("crm");
  });

  it("rejeita arquivo sem as tabelas comuns do CRM", () => {
    const file = path.join(root, "estranho.sqlite");
    const db = new Database(file);
    db.exec("CREATE TABLE companies (id TEXT PRIMARY KEY);");
    db.close();
    expect(() => paths.validateDatabase(file)).toThrow(/CRM/);
  });
});
