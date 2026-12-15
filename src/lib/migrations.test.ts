import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const require = createRequire(import.meta.url);
const migrationsModule = require("../../database/migrate.cjs") as {
  readAppliedIf: (sql: string) => string | null;
  listMigrations: (migrationsDir: string) => Array<{
    version: string;
    name: string;
    filename: string;
    sql: string;
    appliedIf: string | null;
  }>;
  backupPathFor: (databasePath: string, now?: Date) => string;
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
  runMigrationsFile: (options: {
    databasePath?: string;
    migrationsDir?: string;
    schemaFile?: string;
    onBackup?: (backupPath: string) => void;
  }) => {
    isNew: boolean;
    applied: string[];
    adopted: string[];
    backupPath: string | null;
  };
};
const {
  readAppliedIf,
  listMigrations,
  backupPathFor,
  migrateDatabase,
  runMigrationsFile,
} = migrationsModule;
const Database = require("better-sqlite3") as typeof import("better-sqlite3");
const migrateScript = require.resolve("../../database/migrate.cjs");

const SOFT_DELETE_APPLIED_IF =
  "SELECT 1 FROM pragma_table_info('contacts') WHERE name = 'is_active'";
const COMPANIES_MIGRATION_DIR = path.resolve(
  process.cwd(),
  "database/migrations",
);

type SqliteDatabase = import("better-sqlite3").Database;

let root: string;

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "crm-migrations-test-"));
});

afterEach(() => {
  fs.rmSync(root, { recursive: true, force: true });
});

function writeMigration(dir: string, filename: string, sql: string) {
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, filename), sql);
}

function writeSchema(sql = "-- schema de teste sem DDL\n") {
  const file = path.join(root, "init.sql");
  fs.writeFileSync(file, sql);
  return file;
}

function databaseFile(name = "crm.sqlite") {
  const file = path.join(root, "banco", name);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  return file;
}

function createExistingDatabase(
  file: string,
  { contactsWithActive = false } = {},
): SqliteDatabase {
  const db = new Database(file);
  db.exec("CREATE TABLE clients (id TEXT PRIMARY KEY)");
  db.exec(
    `CREATE TABLE contacts (id TEXT PRIMARY KEY, client_id TEXT${
      contactsWithActive ? ", is_active INTEGER NOT NULL DEFAULT 1" : ""
    })`,
  );
  return db;
}

function tableExists(db: SqliteDatabase, table: string) {
  return Boolean(
    db
      .prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?")
      .get(table),
  );
}

function columnExists(db: SqliteDatabase, table: string, column: string) {
  return Boolean(
    db
      .prepare(`SELECT 1 FROM pragma_table_info(?) WHERE name = ?`)
      .get(table, column),
  );
}

function recordedVersions(db: SqliteDatabase) {
  return db
    .prepare("SELECT version FROM schema_migrations ORDER BY version")
    .all()
    .map((row) => (row as { version: string }).version);
}

function backupFiles(dir: string) {
  return fs.readdirSync(dir).filter((file) => file.includes(".bak-"));
}

describe("migration 014: catálogo de oportunidades", () => {
  it("cria catálogo no banco existente sem modificar valores históricos", () => {
    const db = new Database(":memory:");
    try {
      db.exec("CREATE TABLE opportunities (id TEXT PRIMARY KEY, technology TEXT, service_type TEXT)");
      db.prepare("INSERT INTO opportunities (id, technology, service_type) VALUES (?, ?, ?)").run("opp-1", "Legado", "Serviço legado");
      const sql = fs.readFileSync(path.join(COMPANIES_MIGRATION_DIR, "014_opportunity_options.sql"), "utf8");
      db.exec(sql);
      expect(tableExists(db, "opportunity_options")).toBe(true);
      db.prepare("INSERT INTO opportunity_options (id, type, name) VALUES (?, ?, ?)").run("opt-1", "technology", "Novo");
      expect(() => db.prepare("INSERT INTO opportunity_options (id, type, name) VALUES (?, ?, ?)").run("opt-2", "technology", "Novo")).toThrow();
      expect(() => db.prepare("INSERT INTO opportunity_options (id, type, name) VALUES (?, ?, ?)").run("opt-3", "inválido", "Novo")).toThrow();
      expect(db.prepare("SELECT technology, service_type FROM opportunities WHERE id = ?").get("opp-1")).toEqual({ technology: "Legado", service_type: "Serviço legado" });
    } finally {
      db.close();
    }
  });
});

function createLegacyTasksDatabase(db: SqliteDatabase) {
  db.pragma("foreign_keys = ON");
  db.exec(`
    CREATE TABLE companies (id TEXT PRIMARY KEY, is_active INTEGER NOT NULL DEFAULT 1);
    CREATE TABLE contacts (
      id TEXT PRIMARY KEY,
      company_id TEXT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
      is_active INTEGER NOT NULL DEFAULT 1,
      UNIQUE (id, company_id)
    );
    CREATE TABLE opportunities (id TEXT PRIMARY KEY);
    CREATE TABLE leads (id TEXT PRIMARY KEY, is_active INTEGER NOT NULL DEFAULT 1);
    CREATE TABLE tasks (
      id TEXT PRIMARY KEY,
      contact_type TEXT NOT NULL CHECK (contact_type IN ('email','telefone','compromisso')),
      subject TEXT NOT NULL CHECK (length(trim(subject)) > 0),
      description TEXT,
      scheduled_at TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'Aberto' CHECK (status IN ('Aberto','Concluído')),
      company_id TEXT NOT NULL REFERENCES companies(id) ON DELETE RESTRICT,
      contact_id TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
      updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
      CONSTRAINT task_contact_client_fk
        FOREIGN KEY (contact_id, company_id)
        REFERENCES contacts(id, company_id) ON DELETE RESTRICT
    );
    CREATE INDEX tasks_scheduled_at_idx ON tasks(scheduled_at);
    CREATE INDEX tasks_company_id_idx ON tasks(company_id);
    INSERT INTO companies (id) VALUES ('company-1'), ('company-2');
    INSERT INTO contacts (id, company_id)
    VALUES ('contact-1', 'company-1'), ('contact-2', 'company-2');
    INSERT INTO opportunities (id) VALUES ('opportunity-1');
    INSERT INTO leads (id) VALUES ('lead-1');
  `);
}

function applyTaskContextsMigration(db: SqliteDatabase) {
  const migrationsDir = path.join(root, "task-context-migrations");
  writeMigration(
    migrationsDir,
    "009_task_contexts.sql",
    fs.readFileSync(
      path.join(process.cwd(), "database/migrations/009_task_contexts.sql"),
      "utf8",
    ),
  );
  return migrateDatabase(db, {
    databasePath: ":memory:",
    migrationsDir,
    schemaFile: writeSchema(),
  });
}

function insertTask(db: SqliteDatabase, id: string) {
  db.prepare(
    `INSERT INTO tasks (id, contact_type, subject, scheduled_at)
     VALUES (?, 'email', ?, '2026-12-10T12:00:00.000Z')`,
  ).run(id, `Task ${id}`);
}

function insertTaskEntityLink(
  db: SqliteDatabase,
  taskId: string,
  entityType: string,
  entityId: string,
) {
  db.prepare(
    `INSERT INTO task_entity_links (task_id, entity_type, entity_id)
     VALUES (?, ?, ?)`,
  ).run(taskId, entityType, entityId);
}

describe("readAppliedIf", () => {
  it("extrai a SQL do marcador sem o ponto e vírgula final", () => {
    const sql = `-- @applied-if: ${SOFT_DELETE_APPLIED_IF};\nALTER TABLE contacts ADD COLUMN is_active INTEGER;\n`;

    expect(readAppliedIf(sql)).toBe(SOFT_DELETE_APPLIED_IF);
  });

  it("retorna null quando a migration não tem marcador", () => {
    expect(
      readAppliedIf("ALTER TABLE contacts ADD COLUMN extra TEXT;"),
    ).toBeNull();
  });

  it("ignora o marcador fora da primeira linha", () => {
    const sql = `-- comentário inicial\n-- @applied-if: ${SOFT_DELETE_APPLIED_IF}\n`;

    expect(readAppliedIf(sql)).toBeNull();
  });
});

describe("listMigrations", () => {
  it("ordena as migrations por versão", () => {
    const dir = path.join(root, "migrations");
    writeMigration(dir, "002_segunda.sql", "CREATE TABLE b (id TEXT);");
    writeMigration(dir, "001_primeira.sql", "CREATE TABLE a (id TEXT);");

    expect(listMigrations(dir).map((migration) => migration.version)).toEqual([
      "001",
      "002",
    ]);
  });

  it("ignora arquivos fora do padrão de nome", () => {
    const dir = path.join(root, "migrations");
    writeMigration(dir, "001_primeira.sql", "-- migration válida\n");
    writeMigration(dir, "README.md", "# Migrations\n");
    writeMigration(dir, "notas.txt", "texto qualquer\n");
    writeMigration(dir, "1_curta.sql", "-- versão incompleta\n");
    fs.mkdirSync(path.join(dir, "002_diretorio.sql"));

    const migrations = listMigrations(dir);

    expect(migrations.map((migration) => migration.filename)).toEqual([
      "001_primeira.sql",
    ]);
    expect(migrations[0]).toMatchObject({
      version: "001",
      name: "primeira",
      appliedIf: null,
    });
  });

  it("aceita um diretório sem migrations", () => {
    const dir = path.join(root, "vazio");
    fs.mkdirSync(dir, { recursive: true });

    expect(listMigrations(dir)).toEqual([]);
  });

  it("lança erro claro para versão duplicada", () => {
    const dir = path.join(root, "migrations");
    writeMigration(dir, "001_a.sql", "-- a\n");
    writeMigration(dir, "001_b.sql", "-- b\n");

    expect(() => listMigrations(dir)).toThrow(/duplicada.*001|001.*duplicada/);
  });

  it("recusa @applied-if que não é SELECT/WITH citando a versão e o arquivo", () => {
    const dir = path.join(root, "migrations");
    writeMigration(
      dir,
      "001_apaga.sql",
      "-- @applied-if: DELETE FROM contacts;\nSELECT 1;\n",
    );

    expect(() => listMigrations(dir)).toThrow(
      /migration 001 \(001_apaga\.sql\).*SELECT ou WITH/,
    );
  });
});

describe("backupPathFor", () => {
  it("não sobrescreve um backup existente e usa sufixo -2", () => {
    const file = path.join(root, "banco", "crm.sqlite");
    const now = new Date(2026, 0, 2, 3, 4, 5);
    const first = `${file}.bak-20260102030405`;
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(first, "backup existente");

    expect(backupPathFor(file, now)).toBe(`${first}-2`);
  });

  it("devolve o primeiro caminho livre", () => {
    const file = path.join(root, "banco", "crm.sqlite");
    const now = new Date(2026, 0, 2, 3, 4, 5);

    expect(backupPathFor(file, now)).toBe(`${file}.bak-20260102030405`);
  });
});

describe("migrateDatabase em banco novo", () => {
  it("usa init.sql como baseline sem executar o DDL histórico", () => {
    const dir = path.join(root, "migrations");
    writeMigration(
      dir,
      "001_contacts_soft_delete.sql",
      `-- @applied-if: ${SOFT_DELETE_APPLIED_IF};\nALTER TABLE contacts ADD COLUMN is_active INTEGER NOT NULL DEFAULT 1;\n`,
    );
    writeMigration(
      dir,
      "002_tabela_nova.sql",
      "CREATE TABLE ddl_historico (id TEXT);\n",
    );
    const schemaFile = writeSchema(
      "CREATE TABLE contacts (id TEXT PRIMARY KEY, is_active INTEGER NOT NULL DEFAULT 1);\n",
    );
    const db = new Database(":memory:");

    const summary = migrateDatabase(db, {
      databasePath: ":memory:",
      migrationsDir: dir,
      schemaFile,
    });

    expect(summary).toEqual({
      isNew: true,
      applied: [],
      adopted: ["001", "002"],
      backupPath: null,
    });
    expect(recordedVersions(db)).toEqual(["001", "002"]);
    expect(columnExists(db, "contacts", "is_active")).toBe(true);
    expect(tableExists(db, "ddl_historico")).toBe(false);
    db.close();
  });

  it("falha quando init.sql não reflete uma migration histórica", () => {
    const dir = path.join(root, "migrations");
    writeMigration(
      dir,
      "001_contacts_soft_delete.sql",
      `-- @applied-if: ${SOFT_DELETE_APPLIED_IF};\nALTER TABLE contacts ADD COLUMN is_active INTEGER;\n`,
    );
    const schemaFile = writeSchema(
      "CREATE TABLE contacts (id TEXT PRIMARY KEY);\n",
    );
    const db = new Database(":memory:");

    expect(() =>
      migrateDatabase(db, {
        databasePath: ":memory:",
        migrationsDir: dir,
        schemaFile,
      }),
    ).toThrow(/init\.sql.*desatualizado/);
    db.close();
  });
});

describe("migrateDatabase em banco existente", () => {
  it("aplica a migration pendente, registra a versão e cria backup", () => {
    const file = databaseFile();
    const db = createExistingDatabase(file);
    const dir = path.join(root, "migrations");
    writeMigration(
      dir,
      "001_contacts_soft_delete.sql",
      `-- @applied-if: ${SOFT_DELETE_APPLIED_IF};\nALTER TABLE contacts ADD COLUMN is_active INTEGER NOT NULL DEFAULT 1;\n`,
    );
    const schemaFile = writeSchema();

    const summary = migrateDatabase(db, {
      databasePath: file,
      migrationsDir: dir,
      schemaFile,
    });

    expect(summary.isNew).toBe(false);
    expect(summary.applied).toEqual(["001"]);
    expect(summary.adopted).toEqual([]);
    expect(columnExists(db, "contacts", "is_active")).toBe(true);
    expect(recordedVersions(db)).toEqual(["001"]);
    expect(summary.backupPath).not.toBeNull();
    expect(fs.existsSync(summary.backupPath as string)).toBe(true);
    expect(fs.statSync(summary.backupPath as string).size).toBeGreaterThan(0);
    db.close();
  });

  it("adota a migration sem executar o DDL quando o efeito já existe", () => {
    const file = databaseFile();
    const db = createExistingDatabase(file, { contactsWithActive: true });
    const dir = path.join(root, "migrations");
    // Executar este SQL em um banco que já tem is_active falharia com
    // "duplicate column name", provando que o DDL não rodou.
    writeMigration(
      dir,
      "001_contacts_soft_delete.sql",
      `-- @applied-if: ${SOFT_DELETE_APPLIED_IF};\nALTER TABLE contacts ADD COLUMN is_active INTEGER NOT NULL DEFAULT 1;\n`,
    );
    const schemaFile = writeSchema();

    const summary = migrateDatabase(db, {
      databasePath: file,
      migrationsDir: dir,
      schemaFile,
    });

    expect(summary.applied).toEqual([]);
    expect(summary.adopted).toEqual(["001"]);
    expect(columnExists(db, "contacts", "is_active")).toBe(true);
    expect(
      db
        .prepare(
          "SELECT COUNT(*) AS total FROM pragma_table_info('contacts') WHERE name = 'is_active'",
        )
        .get(),
    ).toEqual({ total: 1 });
    expect(recordedVersions(db)).toEqual(["001"]);
    db.close();
  });

  it("é idempotente e não cria backup nem duplica registros na segunda execução", () => {
    const file = databaseFile();
    const db = createExistingDatabase(file);
    const dir = path.join(root, "migrations");
    writeMigration(
      dir,
      "001_contacts_soft_delete.sql",
      `-- @applied-if: ${SOFT_DELETE_APPLIED_IF};\nALTER TABLE contacts ADD COLUMN is_active INTEGER NOT NULL DEFAULT 1;\n`,
    );
    const schemaFile = writeSchema();
    const options = { databasePath: file, migrationsDir: dir, schemaFile };

    migrateDatabase(db, options);
    const backupsAfterFirst = backupFiles(path.dirname(file));
    const second = migrateDatabase(db, options);

    expect(backupsAfterFirst).toHaveLength(1);
    expect(second).toEqual({
      isNew: false,
      applied: [],
      adopted: [],
      backupPath: null,
    });
    expect(backupFiles(path.dirname(file))).toHaveLength(1);
    expect(recordedVersions(db)).toEqual(["001"]);
    expect(
      db.prepare("SELECT COUNT(*) AS total FROM schema_migrations").get(),
    ).toEqual({ total: 1 });
    db.close();
  });

  it("aplica migrations antes do schema atual para novos índices de init.sql", () => {
    const file = databaseFile();
    const db = createExistingDatabase(file);
    const dir = path.join(root, "migrations");
    writeMigration(
      dir,
      "001_contacts_nickname.sql",
      "ALTER TABLE contacts ADD COLUMN nickname TEXT;\n",
    );
    // Se o schema fosse aplicado antes da migration, este índice falharia
    // com "no such column: nickname".
    const schemaFile = writeSchema(
      "CREATE INDEX IF NOT EXISTS contacts_nickname_idx ON contacts(nickname);\n",
    );

    const summary = migrateDatabase(db, {
      databasePath: file,
      migrationsDir: dir,
      schemaFile,
    });

    expect(summary.applied).toEqual(["001"]);
    expect(
      db
        .prepare(
          "SELECT 1 FROM sqlite_master WHERE type = 'index' AND name = 'contacts_nickname_idx'",
        )
        .get(),
    ).toBeTruthy();
    db.close();
  });

  it("recusa downgrade sem alterar o banco", () => {
    const file = databaseFile();
    const db = createExistingDatabase(file);
    db.exec(
      "CREATE TABLE schema_migrations (version TEXT PRIMARY KEY, name TEXT NOT NULL);" +
        "INSERT INTO schema_migrations (version, name) VALUES ('999', 'futura');",
    );
    const dir = path.join(root, "migrations");
    writeMigration(
      dir,
      "001_tabela_nova.sql",
      "CREATE TABLE nao_deveria_existir (id TEXT);\n",
    );
    const schemaFile = writeSchema(
      "CREATE TABLE IF NOT EXISTS schema_de_init (id TEXT);\n",
    );

    expect(() =>
      migrateDatabase(db, {
        databasePath: file,
        migrationsDir: dir,
        schemaFile,
      }),
    ).toThrow(/versão mais nova|desconhecidas/);
    expect(tableExists(db, "nao_deveria_existir")).toBe(false);
    expect(tableExists(db, "schema_de_init")).toBe(false);
    expect(recordedVersions(db)).toEqual(["999"]);
    db.close();
  });

  it("mantém a primeira migration e faz rollback da segunda ao falhar no meio", () => {
    const file = databaseFile();
    const db = createExistingDatabase(file);
    const dir = path.join(root, "migrations");
    writeMigration(
      dir,
      "001_primeira.sql",
      "CREATE TABLE first_step (id TEXT PRIMARY KEY);\n",
    );
    writeMigration(
      dir,
      "002_segunda.sql",
      "ALTER TABLE first_step ADD COLUMN extra TEXT;\nISTO NÃO É SQL VÁLIDO;\n",
    );
    const schemaFile = writeSchema();

    expect(() =>
      migrateDatabase(db, {
        databasePath: file,
        migrationsDir: dir,
        schemaFile,
      }),
    ).toThrow(/migration 002 \(002_segunda\.sql\)/);

    expect(tableExists(db, "first_step")).toBe(true);
    expect(columnExists(db, "first_step", "extra")).toBe(false);
    expect(recordedVersions(db)).toEqual(["001"]);
    db.close();
  });

  it("não cria backup para banco em memória", () => {
    const db = new Database(":memory:");
    db.exec(
      "CREATE TABLE clients (id TEXT PRIMARY KEY);" +
        "CREATE TABLE contacts (id TEXT PRIMARY KEY, client_id TEXT);",
    );
    const dir = path.join(root, "migrations");
    writeMigration(
      dir,
      "001_contacts_soft_delete.sql",
      "ALTER TABLE contacts ADD COLUMN is_active INTEGER NOT NULL DEFAULT 1;\n",
    );
    const schemaFile = writeSchema();

    const summary = migrateDatabase(db, {
      databasePath: ":memory:",
      migrationsDir: dir,
      schemaFile,
    });

    expect(summary.applied).toEqual(["001"]);
    expect(summary.backupPath).toBeNull();
    expect(columnExists(db, "contacts", "is_active")).toBe(true);
    db.close();
  });
});

describe("validação de caminho", () => {
  it("lança erro claro quando o caminho do banco não é informado", () => {
    const db = new Database(":memory:");

    expect(() => migrateDatabase(db, {})).toThrow(/caminho do banco/i);
    expect(() => migrateDatabase(db, { databasePath: "" })).toThrow(
      /caminho do banco/i,
    );
    db.close();
  });
});

describe("migration 007: adoção do schema companies", () => {
  function createRenamedSchema(
    db: SqliteDatabase,
    {
      missingCompanyId,
      legacyClientId,
    }: { missingCompanyId?: string; legacyClientId?: string } = {},
  ) {
    // Os triggers das migrations 008/009/010 referenciam is_active de companies,
    // contacts e leads; o SQLite compila os corpos em qualquer mudança de schema.
    db.exec(
      "CREATE TABLE companies (id TEXT PRIMARY KEY, is_active INTEGER NOT NULL DEFAULT 1)",
    );
    for (const table of ["contacts", "opportunities", "tasks", "events"]) {
      const columns = [];
      if (table !== missingCompanyId) columns.push("company_id TEXT");
      if (table === legacyClientId) columns.push("client_id TEXT");
      if (table === "contacts") columns.push("is_active INTEGER NOT NULL DEFAULT 1");
      if (table === "tasks") {
        db.exec(`
          CREATE TABLE tasks (
            id TEXT PRIMARY KEY,
            contact_type TEXT NOT NULL,
            subject TEXT NOT NULL,
            description TEXT,
            scheduled_at TEXT NOT NULL,
            status TEXT NOT NULL DEFAULT 'Aberto',
            company_id TEXT NOT NULL,
            contact_id TEXT NOT NULL,
            created_at TEXT NOT NULL DEFAULT '2026-01-01T00:00:00.000Z',
            updated_at TEXT NOT NULL DEFAULT '2026-01-01T00:00:00.000Z'
          )
        `);
      } else {
        db.exec(
          `CREATE TABLE ${table} (id TEXT PRIMARY KEY${columns.length ? `, ${columns.join(", ")}` : ""})`,
        );
      }
    }
    db.exec(
      "CREATE UNIQUE INDEX contacts_id_company_id_uidx ON contacts(id, company_id)",
    );
    db.exec(
      "CREATE TABLE schema_migrations (version TEXT PRIMARY KEY, name TEXT NOT NULL)",
    );
    db.exec(
      "CREATE TABLE leads (id TEXT PRIMARY KEY, status TEXT NOT NULL, disqualification_reason TEXT, is_active INTEGER NOT NULL DEFAULT 1)",
    );
    const insert = db.prepare(
      "INSERT INTO schema_migrations (version, name) VALUES (?, ?)",
    );
    for (let version = 1; version <= 6; version += 1) {
      insert.run(String(version).padStart(3, "0"), `migration_${version}`);
    }
    insert.run("008", "lead_status_history");
  }

  it("adota 007 quando a tabela e todas as colunas estão no estado canônico", () => {
    const db = new Database(":memory:");
    createRenamedSchema(db);

    const summary = migrateDatabase(db, {
      databasePath: ":memory:",
      migrationsDir: COMPANIES_MIGRATION_DIR,
      schemaFile: writeSchema(),
    });

    expect(summary.adopted).toContain("007");
    expect(recordedVersions(db)).toContain("007");
    db.close();
  });

  it.each([
    ["sem a coluna company_id em events", { missingCompanyId: "events" }],
    ["com uma coluna client_id legada", { legacyClientId: "events" }],
  ])(
    "não adota nem registra 007 quando o estado está parcial (%s)",
    (_description, partialSchema) => {
      const db = new Database(":memory:");
      createRenamedSchema(db, partialSchema);

      expect(() =>
        migrateDatabase(db, {
          databasePath: ":memory:",
          migrationsDir: COMPANIES_MIGRATION_DIR,
          schemaFile: writeSchema(),
        }),
      ).toThrow(/no such table: clients/i);
      expect(recordedVersions(db)).not.toContain("007");
      db.close();
    },
  );
});

describe("migration 008: histórico de status dos leads", () => {
  const uuidV4Pattern =
    /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

  it("preserva leads e registra snapshot do motivo apenas para baseline desqualificado", () => {
    const db = new Database(":memory:");
    db.pragma("foreign_keys = ON");
    db.exec(`
      CREATE TABLE companies (id TEXT PRIMARY KEY);
      CREATE TABLE leads (
        id TEXT PRIMARY KEY,
        status TEXT NOT NULL,
        disqualification_reason TEXT,
        created_at TEXT NOT NULL
      );
      INSERT INTO leads (id, status, disqualification_reason, created_at) VALUES
        ('lead-new', 'Novo', NULL, '2020-01-02T03:04:05.000Z'),
        ('lead-qualified', 'Qualificado', NULL, '2021-02-03T04:05:06.000Z'),
        ('lead-disqualified', 'Desqualificado', 'Prazo', '2022-03-04T05:06:07.000Z');
    `);
    const migrationsDir = path.join(root, "lead-status-migrations");
    writeMigration(
      migrationsDir,
      "008_lead_status_history.sql",
      fs.readFileSync(
        path.join(
          process.cwd(),
          "database/migrations/008_lead_status_history.sql",
        ),
        "utf8",
      ),
    );
    const deployedAt = Date.now();
    const summary = migrateDatabase(db, {
      databasePath: ":memory:",
      migrationsDir,
      schemaFile: writeSchema(),
    });
    const finishedAt = Date.now();

    expect(summary.applied).toEqual(["008"]);
    expect(
      db
        .prepare(
          "SELECT id, status, disqualification_reason, created_at FROM leads ORDER BY id",
        )
        .all(),
    ).toEqual([
      {
        id: "lead-disqualified",
        status: "Desqualificado",
        disqualification_reason: "Prazo",
        created_at: "2022-03-04T05:06:07.000Z",
      },
      {
        id: "lead-new",
        status: "Novo",
        disqualification_reason: null,
        created_at: "2020-01-02T03:04:05.000Z",
      },
      {
        id: "lead-qualified",
        status: "Qualificado",
        disqualification_reason: null,
        created_at: "2021-02-03T04:05:06.000Z",
      },
    ]);

    const history = db
      .prepare(
        `SELECT id, lead_id, from_status, to_status, changed_at, event_order,
                disqualification_reason_snapshot
         FROM lead_status_history ORDER BY lead_id, event_order`,
      )
      .all() as Array<{
      id: string;
      lead_id: string;
      from_status: string | null;
      to_status: string;
      changed_at: string;
      event_order: number;
      disqualification_reason_snapshot: string | null;
    }>;
    expect(history).toHaveLength(3);
    expect(history).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          lead_id: "lead-disqualified",
          from_status: null,
          to_status: "Desqualificado",
          event_order: 1,
          disqualification_reason_snapshot: "Prazo",
        }),
        expect.objectContaining({
          lead_id: "lead-new",
          from_status: null,
          to_status: "Novo",
          event_order: 1,
          disqualification_reason_snapshot: null,
        }),
        expect.objectContaining({
          lead_id: "lead-qualified",
          from_status: null,
          to_status: "Qualificado",
          event_order: 1,
          disqualification_reason_snapshot: null,
        }),
      ]),
    );

    for (const row of history) {
      expect(row.id).toMatch(uuidV4Pattern);
      expect(row.changed_at).toMatch(
        /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/,
      );
      const timestamp = Date.parse(row.changed_at);
      expect(timestamp).toBeGreaterThanOrEqual(deployedAt);
      expect(timestamp).toBeLessThanOrEqual(finishedAt);
    }

    expect(() =>
      db
        .prepare(
          `INSERT INTO lead_status_history
             (id, lead_id, from_status, to_status, changed_at, event_order,
              disqualification_reason_snapshot)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          "invalid-disqualification",
          "lead-new",
          "Novo",
          "Desqualificado",
          "2026-12-09T12:00:00.000Z",
          2,
          null,
        ),
    ).toThrow(/CHECK constraint failed/i);
    expect(() =>
      db
        .prepare(
          `INSERT INTO lead_status_history
             (id, lead_id, from_status, to_status, changed_at, event_order,
              disqualification_reason_snapshot)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          "invalid-snapshot-pairing",
          "lead-new",
          "Novo",
          "Em contato",
          "2026-12-09T12:00:00.000Z",
          2,
          "Prazo",
        ),
    ).toThrow(/CHECK constraint failed/i);
    db.close();
  });

  it("falha sem adotar uma tabela parcial preexistente", () => {
    const db = new Database(":memory:");
    db.exec(`
      CREATE TABLE clients (id TEXT PRIMARY KEY);
      CREATE TABLE contacts (id TEXT PRIMARY KEY);
      CREATE TABLE opportunities (id TEXT PRIMARY KEY);
      CREATE TABLE tasks (id TEXT PRIMARY KEY);
      CREATE TABLE leads (
        id TEXT PRIMARY KEY,
        status TEXT NOT NULL,
        disqualification_reason TEXT
      );
      CREATE TABLE schema_migrations (
        version TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        applied_at TEXT NOT NULL DEFAULT '2026-12-09T12:00:00.000Z'
      );
      INSERT INTO schema_migrations (version, name) VALUES
        ('001', 'contacts_soft_delete'),
        ('002', 'app_settings'),
        ('003', 'events'),
        ('004', 'leads'),
        ('005', 'contacts_address'),
        ('006', 'clients_lead_fields'),
        ('007', 'rename_clients_to_companies');
      CREATE TABLE lead_status_history (id TEXT, lead_id TEXT);
    `);

    expect(() =>
      migrateDatabase(db, {
        databasePath: ":memory:",
        migrationsDir: COMPANIES_MIGRATION_DIR,
        schemaFile: writeSchema(),
      }),
    ).toThrow(/lead_status_history already exists/i);
    expect(recordedVersions(db)).toEqual([
      "001",
      "002",
      "003",
      "004",
      "005",
      "006",
      "007",
    ]);
    expect(
      db
        .prepare("SELECT name FROM pragma_table_info('lead_status_history')")
        .all(),
    ).toEqual([{ name: "id" }, { name: "lead_id" }]);
    db.close();
  });
});

describe("migration 009: contextos de tarefas", () => {
  it("preserva todos os dados e vínculos legados ao reconstruir tasks", () => {
    const db = new Database(":memory:");
    createLegacyTasksDatabase(db);
    db.prepare(
      `INSERT INTO tasks
         (id, contact_type, subject, description, scheduled_at, status,
          company_id, contact_id, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      "task-existing",
      "telefone",
      "Retorno comercial",
      "Detalhes legados",
      "2024-01-02T03:04:05.000Z",
      "Concluído",
      "company-1",
      "contact-1",
      "2023-01-02T03:04:05.000Z",
      "2023-02-03T04:05:06.000Z",
    );

    const summary = applyTaskContextsMigration(db);

    expect(summary.applied).toEqual(["009"]);
    expect(
      db
        .prepare(
          `SELECT id, contact_type, subject, description, scheduled_at, status,
                  created_at, updated_at
           FROM tasks WHERE id = 'task-existing'`,
        )
        .get(),
    ).toEqual({
      id: "task-existing",
      contact_type: "telefone",
      subject: "Retorno comercial",
      description: "Detalhes legados",
      scheduled_at: "2024-01-02T03:04:05.000Z",
      status: "Concluído",
      created_at: "2023-01-02T03:04:05.000Z",
      updated_at: "2023-02-03T04:05:06.000Z",
    });

    expect(
      db
        .prepare("SELECT task_id, entity_type, entity_id FROM task_entity_links")
        .all(),
    ).toEqual([
      {
        task_id: "task-existing",
        entity_type: "company",
        entity_id: "company-1",
      },
    ]);
    expect(
      db
        .prepare(
          "SELECT task_id, contact_id FROM task_contact_associations",
        )
        .all(),
    ).toEqual([{ task_id: "task-existing", contact_id: "contact-1" }]);

    const taskColumns = db
      .prepare("SELECT name FROM pragma_table_info('tasks') ORDER BY cid")
      .all()
      .map((row) => (row as { name: string }).name);
    expect(taskColumns).toEqual([
      "id",
      "contact_type",
      "subject",
      "description",
      "scheduled_at",
      "status",
      "created_at",
      "updated_at",
    ]);

    const indexes = db
      .prepare(
        "SELECT name FROM sqlite_master WHERE type = 'index' AND tbl_name IN ('tasks', 'task_entity_links', 'task_contact_associations')",
      )
      .all()
      .map((row) => (row as { name: string }).name);
    expect(indexes).toEqual(
      expect.arrayContaining([
        "tasks_scheduled_at_idx",
        "task_entity_links_entity_idx",
        "task_contact_associations_contact_id_idx",
      ]),
    );

    expect(db.pragma("foreign_key_list(tasks)")).toEqual([]);
    expect(
      db.pragma("foreign_key_list(task_entity_links)").map((row) => ({
        table: (row as { table: string }).table,
        from: (row as { from: string }).from,
        to: (row as { to: string }).to,
        on_delete: (row as { on_delete: string }).on_delete,
      })),
    ).toEqual([
      { table: "tasks", from: "task_id", to: "id", on_delete: "CASCADE" },
    ]);
    expect(
      db.pragma("foreign_key_list(task_contact_associations)").map((row) => ({
        table: (row as { table: string }).table,
        from: (row as { from: string }).from,
        to: (row as { to: string }).to,
        on_delete: (row as { on_delete: string }).on_delete,
      })),
    ).toEqual(
      expect.arrayContaining([
        { table: "tasks", from: "task_id", to: "id", on_delete: "CASCADE" },
        {
          table: "contacts",
          from: "contact_id",
          to: "id",
          on_delete: "RESTRICT",
        },
      ]),
    );
    db.close();
  });

  it("valida tipos e alvos dos quatro contextos, sem exigir contato em tarefa de empresa", () => {
    const db = new Database(":memory:");
    createLegacyTasksDatabase(db);
    applyTaskContextsMigration(db);

    for (const id of [
      "task-company",
      "task-company-no-contact",
      "task-contact",
      "task-opportunity",
      "task-lead",
      "task-no-link",
      "task-invalid-1",
      "task-invalid-2",
      "task-invalid-3",
      "task-invalid-4",
      "task-invalid-5",
      "task-invalid-6",
      "task-invalid-7",
      "task-invalid-8",
      "task-invalid-9",
    ]) {
      insertTask(db, id);
    }

    insertTaskEntityLink(db, "task-company", "company", "company-1");
    insertTaskEntityLink(
      db,
      "task-company-no-contact",
      "company",
      "company-2",
    );
    insertTaskEntityLink(db, "task-contact", "contact", "contact-1");
    insertTaskEntityLink(
      db,
      "task-opportunity",
      "opportunity",
      "opportunity-1",
    );
    insertTaskEntityLink(db, "task-lead", "lead", "lead-1");
    expect(
      db
        .prepare(
          "SELECT task_id, entity_type FROM task_entity_links ORDER BY task_id",
        )
        .all(),
    ).toEqual([
      { task_id: "task-company", entity_type: "company" },
      { task_id: "task-company-no-contact", entity_type: "company" },
      { task_id: "task-contact", entity_type: "contact" },
      { task_id: "task-lead", entity_type: "lead" },
      { task_id: "task-opportunity", entity_type: "opportunity" },
    ]);
    expect(
      db
        .prepare("SELECT COUNT(*) AS total FROM task_entity_links WHERE task_id = 'task-no-link'")
        .get(),
    ).toEqual({ total: 0 });

    const invalidLinks = [
      ["task-invalid-1", "company", "missing"],
      ["task-invalid-2", "contact", "missing"],
      ["task-invalid-3", "opportunity", "missing"],
      ["task-invalid-4", "lead", "missing"],
      ["task-invalid-5", "company", "inactive-company"],
      ["task-invalid-6", "contact", "inactive-contact"],
      ["task-invalid-7", "lead", "inactive-lead"],
      ["task-invalid-8", "account", "company-1"],
      ["task-invalid-9", "contact", "inactive-company-contact"],
    ];
    db.exec(`
      INSERT INTO companies (id, is_active) VALUES ('inactive-company', 0);
      INSERT INTO contacts (id, company_id, is_active)
        VALUES ('inactive-contact', 'company-1', 0);
      INSERT INTO contacts (id, company_id, is_active)
        VALUES ('inactive-company-contact', 'inactive-company', 1);
      INSERT INTO leads (id, is_active) VALUES ('inactive-lead', 0);
    `);
    for (const [taskId, entityType, entityId] of invalidLinks) {
      expect(() =>
        insertTaskEntityLink(db, taskId, entityType, entityId),
      ).toThrow(/task .*target|invalid task entity type/i);
    }

    expect(() =>
      db
        .prepare(
          "UPDATE task_entity_links SET entity_id = 'missing' WHERE task_id = 'task-company'",
        )
        .run(),
    ).toThrow(/task company target is missing or inactive/i);
    expect(() =>
      insertTaskEntityLink(db, "task-contact", "company", "company-1"),
    ).toThrow(/UNIQUE constraint failed/i);

    db.close();
  });

  it("mantém a associação legada consistente com a empresa do contexto", () => {
    const db = new Database(":memory:");
    createLegacyTasksDatabase(db);
    applyTaskContextsMigration(db);

    for (const id of [
      "task-associated",
      "task-company-without-contact",
      "task-company-mismatch",
    ]) {
      insertTask(db, id);
    }

    insertTaskEntityLink(db, "task-associated", "company", "company-1");
    insertTaskEntityLink(
      db,
      "task-company-without-contact",
      "company",
      "company-2",
    );
    insertTaskEntityLink(db, "task-company-mismatch", "company", "company-2");
    db.prepare(
      `INSERT INTO task_contact_associations (task_id, contact_id)
       VALUES ('task-associated', 'contact-1')`,
    ).run();

    expect(
      db
        .prepare(
          "SELECT task_id FROM task_contact_associations WHERE task_id = 'task-company-without-contact'",
        )
        .get(),
    ).toBeUndefined();
    expect(() =>
      db
        .prepare(
          `INSERT INTO task_contact_associations (task_id, contact_id)
           VALUES ('task-company-mismatch', 'contact-1')`,
        )
        .run(),
    ).toThrow(/must match task company context/i);
    expect(() =>
      db
        .prepare(
          "UPDATE task_contact_associations SET contact_id = 'contact-2' WHERE task_id = 'task-associated'",
        )
        .run(),
    ).toThrow(/must match task company context/i);
    expect(() =>
      db
        .prepare(
          "UPDATE task_entity_links SET entity_id = 'company-2' WHERE task_id = 'task-associated'",
        )
        .run(),
    ).toThrow(/conflicts with associated contact company/i);
    expect(() =>
      db
        .prepare(
          "UPDATE task_entity_links SET entity_type = 'contact', entity_id = 'contact-1' WHERE task_id = 'task-associated'",
        )
        .run(),
    ).toThrow(/conflicts with associated contact company/i);
    expect(() =>
      db
        .prepare(
          "UPDATE contacts SET company_id = 'company-2' WHERE id = 'contact-1'",
        )
        .run(),
    ).toThrow(/contact company conflicts with task association/i);

    db.close();
  });

  it("protege entidades referenciadas e remove vínculos ao excluir a tarefa", () => {
    const db = new Database(":memory:");
    createLegacyTasksDatabase(db);
    db.prepare(
      `INSERT INTO tasks
         (id, contact_type, subject, scheduled_at, company_id, contact_id)
       VALUES ('task-legacy', 'email', 'Legada', '2026-12-10T12:00:00.000Z',
               'company-1', 'contact-1')`,
    ).run();
    applyTaskContextsMigration(db);

    for (const [taskId, entityType, entityId] of [
      ["task-contact", "contact", "contact-1"],
      ["task-opportunity", "opportunity", "opportunity-1"],
      ["task-lead", "lead", "lead-1"],
    ]) {
      insertTask(db, taskId);
      insertTaskEntityLink(db, taskId, entityType, entityId);
    }

    expect(
      db
        .prepare(
          "SELECT task_id, entity_type, entity_id FROM task_entity_links ORDER BY task_id",
        )
        .all(),
    ).toEqual([
      {
        task_id: "task-contact",
        entity_type: "contact",
        entity_id: "contact-1",
      },
      {
        task_id: "task-lead",
        entity_type: "lead",
        entity_id: "lead-1",
      },
      {
        task_id: "task-legacy",
        entity_type: "company",
        entity_id: "company-1",
      },
      {
        task_id: "task-opportunity",
        entity_type: "opportunity",
        entity_id: "opportunity-1",
      },
    ]);

    for (const [table, id] of [
      ["companies", "company-1"],
      ["contacts", "contact-1"],
      ["opportunities", "opportunity-1"],
      ["leads", "lead-1"],
    ]) {
      expect(
        () => db.prepare(`DELETE FROM ${table} WHERE id = ?`).run(id),
        `delete ${table}`,
      ).toThrow(/linked to a task/i);
      expect(
        () =>
          db.prepare(`UPDATE ${table} SET id = 'changed' WHERE id = ?`).run(id),
        `update ${table}`,
      ).toThrow(/linked to a task/i);
    }

    expect(
      db
        .prepare(
          "SELECT task_id, contact_id FROM task_contact_associations WHERE task_id = 'task-legacy'",
        )
        .get(),
    ).toEqual({ task_id: "task-legacy", contact_id: "contact-1" });
    expect(() =>
      db.prepare("DELETE FROM contacts WHERE id = 'contact-1'").run(),
    ).toThrow(/linked to a task/i);

    db.prepare("DELETE FROM tasks WHERE id = 'task-legacy'").run();
    expect(
      db.prepare("SELECT COUNT(*) AS total FROM task_entity_links").get(),
    ).toEqual({ total: 3 });
    expect(
      db
        .prepare("SELECT COUNT(*) AS total FROM task_contact_associations")
        .get(),
    ).toEqual({ total: 0 });

    db.prepare("DELETE FROM tasks").run();
    expect(
      db.prepare("SELECT COUNT(*) AS total FROM task_entity_links").get(),
    ).toEqual({ total: 0 });
    db.prepare("DELETE FROM companies WHERE id = 'company-1'").run();
    db.prepare("DELETE FROM opportunities WHERE id = 'opportunity-1'").run();
    db.prepare("DELETE FROM leads WHERE id = 'lead-1'").run();
    db.close();
  });
});

describe("migration 016: responsável e tipos de tarefa legados", () => {
  it("normaliza apenas os tipos legados e preserva os dados existentes", () => {
    const db = new Database(":memory:");
    db.exec(`CREATE TABLE tasks (id TEXT PRIMARY KEY, contact_type TEXT,
      status TEXT CHECK (status IN ('Agendada', 'Concluída', 'Cancelada')),
      status_changed_at TEXT, updated_at TEXT);
      INSERT INTO tasks VALUES
        ('legacy', 'telefone', 'Cancelada', '2026-12-10T14:00:00.000Z', 'antigo'),
        ('current', 'WhatsApp', 'Agendada', NULL, 'atual');`);
    db.exec(fs.readFileSync(path.join(process.cwd(), "database/migrations/016_task_responsible.sql"), "utf8"));
    expect(db.prepare("SELECT * FROM tasks ORDER BY id").all()).toEqual([
      { id: "current", contact_type: "WhatsApp", status: "Agendada", status_changed_at: null, updated_at: "atual", responsible: null },
      { id: "legacy", contact_type: "Tarefa", status: "Cancelada", status_changed_at: "2026-12-10T14:00:00.000Z", updated_at: "antigo", responsible: null },
    ]);
    db.close();
  });
});

describe("migration 015: data de transição das tarefas", () => {
  it("acrescenta coluna nula sem inferir data a partir de updated_at", () => {
    const db = new Database(":memory:");
    db.exec("CREATE TABLE tasks (id TEXT PRIMARY KEY, status TEXT NOT NULL, updated_at TEXT NOT NULL)");
    db.prepare("INSERT INTO tasks VALUES (?, ?, ?)").run("legacy", "Concluída", "2026-10-20T12:00:00.000Z");
    const migration = fs.readFileSync(path.join(process.cwd(), "database/migrations/015_task_status_changed_at.sql"), "utf8");
    db.exec(migration);
    expect(db.prepare("SELECT status, updated_at, status_changed_at FROM tasks WHERE id = ?").get("legacy")).toEqual({
      status: "Concluída", updated_at: "2026-10-20T12:00:00.000Z", status_changed_at: null,
    });
    db.close();
  });
});

describe("migration 010: ciclo de vida das tarefas", () => {
  function applyTaskLifecycleMigration(db: SqliteDatabase) {
    const migrationsDir = path.join(root, "task-lifecycle-migrations");
    // A 009 também entra no diretório: o migrador recusa bancos que registram
    // versões desconhecidas (guarda de downgrade).
    for (const filename of ["009_task_contexts.sql", "010_task_lifecycle.sql"]) {
      writeMigration(
        migrationsDir,
        filename,
        fs.readFileSync(path.join(process.cwd(), "database/migrations", filename), "utf8"),
      );
    }
    return migrateDatabase(db, {
      databasePath: ":memory:",
      migrationsDir,
      schemaFile: writeSchema(),
    });
  }

  function createTasksForLifecycle() {
    const db = new Database(":memory:");
    createLegacyTasksDatabase(db);
    db.prepare(
      `INSERT INTO tasks
         (id, contact_type, subject, description, scheduled_at, status,
          company_id, contact_id, created_at, updated_at)
       VALUES ('task-open', 'telefone', 'Retorno comercial', 'Detalhes legados',
               '2026-12-10T12:00:00.000Z', 'Aberto', 'company-1', 'contact-1',
               '2026-12-01T08:00:00.000Z', '2026-12-02T09:00:00.000Z')`,
    ).run();
    db.prepare(
      `INSERT INTO tasks
         (id, contact_type, subject, description, scheduled_at, status,
          company_id, contact_id, created_at, updated_at)
       VALUES ('task-done', 'email', 'Proposta enviada', NULL,
               '2026-12-05T12:00:00.000Z', 'Concluído', 'company-1', 'contact-1',
               '2026-11-01T08:00:00.000Z', '2026-11-02T09:00:00.000Z')`,
    ).run();
    applyTaskContextsMigration(db);
    return db;
  }

  it("converte status legados, cria a duração e preserva dados e vínculos", () => {
    const db = createTasksForLifecycle();

    const summary = applyTaskLifecycleMigration(db);

    expect(summary.applied).toEqual(["010"]);
    expect(
      db
        .prepare(
          `SELECT id, contact_type, subject, description, scheduled_at,
                  duration_minutes, status, created_at, updated_at
           FROM tasks ORDER BY id`,
        )
        .all(),
    ).toEqual([
      {
        id: "task-done",
        contact_type: "email",
        subject: "Proposta enviada",
        description: null,
        scheduled_at: "2026-12-05T12:00:00.000Z",
        duration_minutes: null,
        status: "Concluída",
        created_at: "2026-11-01T08:00:00.000Z",
        updated_at: "2026-11-02T09:00:00.000Z",
      },
      {
        id: "task-open",
        contact_type: "telefone",
        subject: "Retorno comercial",
        description: "Detalhes legados",
        scheduled_at: "2026-12-10T12:00:00.000Z",
        duration_minutes: null,
        status: "Agendada",
        created_at: "2026-12-01T08:00:00.000Z",
        updated_at: "2026-12-02T09:00:00.000Z",
      },
    ]);

    expect(
      db.prepare("SELECT task_id, entity_type, entity_id FROM task_entity_links ORDER BY task_id").all(),
    ).toEqual([
      { task_id: "task-done", entity_type: "company", entity_id: "company-1" },
      { task_id: "task-open", entity_type: "company", entity_id: "company-1" },
    ]);
    expect(
      db.prepare("SELECT task_id, contact_id FROM task_contact_associations ORDER BY task_id").all(),
    ).toEqual([
      { task_id: "task-done", contact_id: "contact-1" },
      { task_id: "task-open", contact_id: "contact-1" },
    ]);

    const taskColumns = db
      .prepare("SELECT name FROM pragma_table_info('tasks') ORDER BY cid")
      .all()
      .map((row) => (row as { name: string }).name);
    expect(taskColumns).toEqual([
      "id",
      "contact_type",
      "subject",
      "description",
      "scheduled_at",
      "duration_minutes",
      "status",
      "created_at",
      "updated_at",
    ]);
    expect(
      db
        .prepare(
          "SELECT name FROM sqlite_master WHERE type = 'index' AND name = 'tasks_scheduled_at_idx'",
        )
        .get(),
    ).toEqual({ name: "tasks_scheduled_at_idx" });
    expect(db.pragma("foreign_key_check")).toEqual([]);

    db.close();
  });

  it("aceita apenas os novos status e tipos novos em linhas novas", () => {
    const db = createTasksForLifecycle();
    applyTaskLifecycleMigration(db);

    const insert = db.prepare(
      `INSERT INTO tasks (id, contact_type, subject, scheduled_at, duration_minutes, status)
       VALUES (?, ?, ?, '2026-12-20T12:00:00.000Z', ?, ?)`,
    );

    for (const status of ["Aberto", "Concluído", "Atrasada"]) {
      expect(() => insert.run(`task-${status}`, "Tarefa", "Nova", 30, status)).toThrow(
        /CHECK constraint failed/i,
      );
    }
    for (const duration of [0, -5]) {
      expect(() =>
        insert.run(`task-duration-${duration}`, "Tarefa", "Nova", duration, "Agendada"),
      ).toThrow(/CHECK constraint failed/i);
    }
    expect(() => insert.run("task-invalid-type", "sms", "Nova", null, "Agendada")).toThrow(
      /CHECK constraint failed/i,
    );

    insert.run("task-new", "WhatsApp", "Nova", 45, "Agendada");
    insert.run("task-legacy-type", "email", "Legada", null, "Cancelada");
    expect(
      db
        .prepare("SELECT id, contact_type, status, duration_minutes FROM tasks WHERE id LIKE 'task-%' AND id <> 'task-done' AND id <> 'task-open' ORDER BY id")
        .all(),
    ).toEqual([
      { id: "task-legacy-type", contact_type: "email", status: "Cancelada", duration_minutes: null },
      { id: "task-new", contact_type: "WhatsApp", status: "Agendada", duration_minutes: 45 },
    ]);

    db.close();
  });

  it("continua validando o alvo dos vínculos depois da reconstrução", () => {
    const db = createTasksForLifecycle();
    applyTaskLifecycleMigration(db);
    db.exec(
      "INSERT INTO companies (id, is_active) VALUES ('inactive-company', 0)",
    );
    insertTask(db, "task-after-rebuild");

    expect(() =>
      insertTaskEntityLink(db, "task-after-rebuild", "company", "inactive-company"),
    ).toThrow(/task company target is missing or inactive/i);
    expect(() =>
      insertTaskEntityLink(db, "task-after-rebuild", "company", "missing"),
    ).toThrow(/task company target is missing or inactive/i);
    expect(() =>
      insertTaskEntityLink(db, "task-after-rebuild", "account", "company-1"),
    ).toThrow(/invalid task entity type/i);

    insertTaskEntityLink(db, "task-after-rebuild", "company", "company-1");
    expect(
      db
        .prepare("SELECT entity_type, entity_id FROM task_entity_links WHERE task_id = 'task-after-rebuild'")
        .get(),
    ).toEqual({ entity_type: "company", entity_id: "company-1" });

    db.close();
  });
});

describe("migration 012: contatos de Lead e preferências", () => {
  function migrationOptions() {
    const dir = path.join(root, "contact-preferences-migrations");
    writeMigration(
      dir,
      "012_lead_contacts_preferences.sql",
      fs.readFileSync(
        path.join(process.cwd(), "database/migrations/012_lead_contacts_preferences.sql"),
        "utf8",
      ),
    );
    return { databasePath: ":memory:", migrationsDir: dir, schemaFile: writeSchema() };
  }

  function legacyDb() {
    const db = new Database(":memory:");
    db.pragma("foreign_keys = ON");
    db.exec(`
      CREATE TABLE companies (id TEXT PRIMARY KEY);
      CREATE TABLE contacts (
        id TEXT PRIMARY KEY, company_id TEXT NOT NULL REFERENCES companies(id),
        full_name TEXT NOT NULL, street TEXT
      );
      CREATE TABLE leads (id TEXT PRIMARY KEY);
      INSERT INTO companies VALUES ('company-1');
      INSERT INTO contacts VALUES ('contact-1', 'company-1', 'Pessoa fictícia', 'Rua antiga');
      INSERT INTO leads VALUES ('lead-1');
    `);
    return db;
  }

  it("migra contato legado sem inferir consentimento/proprietário e aplica defaults ao Lead", () => {
    const db = legacyDb();
    const options = migrationOptions();
    expect(migrateDatabase(db, options).applied).toEqual(["012"]);
    expect(
      db.prepare("SELECT company_id, full_name, street, owner_name, do_not_send, address_mode FROM contacts WHERE id = 'contact-1'").get(),
    ).toEqual({
      company_id: "company-1", full_name: "Pessoa fictícia", street: "Rua antiga",
      owner_name: null, do_not_send: 1, address_mode: "own",
    });
    db.prepare("INSERT INTO lead_contacts (id, lead_id, full_name) VALUES (?, ?, ?)").run("lead-contact-1", "lead-1", "Pessoa fictícia");
    expect(db.prepare("SELECT lead_id, owner_name, do_not_send, address_mode FROM lead_contacts WHERE id = ?").get("lead-contact-1"))
      .toEqual({ lead_id: "lead-1", owner_name: null, do_not_send: 1, address_mode: "headquarters" });
    expect(() => db.prepare("INSERT INTO lead_contacts (id, lead_id, full_name, do_not_send) VALUES (?, ?, ?, 2)")
      .run("invalid", "lead-1", "Pessoa fictícia")).toThrow();
    expect(() => db.prepare("INSERT INTO lead_contacts (id, lead_id, full_name) VALUES (?, ?, ?)")
      .run("invalid", "missing", "Pessoa fictícia")).toThrow();
    expect(migrateDatabase(db, options).applied).toEqual([]);
    expect(recordedVersions(db)).toEqual(["012"]);
    db.close();
  });

  it("adota o schema inicial completo sem alterar contatos existentes", () => {
    const db = new Database(":memory:");
    db.pragma("foreign_keys = ON");
    db.exec(fs.readFileSync(path.join(process.cwd(), "database/init.sql"), "utf8"));
    const options = migrationOptions();
    const result = migrateDatabase(db, options);
    expect(result.adopted).toEqual(["012"]);
    expect(result.applied).toEqual([]);
    expect(columnExists(db, "contacts", "owner_name")).toBe(true);
    expect(tableExists(db, "lead_contacts")).toBe(true);
    db.close();
  });
});

describe("runMigrationsFile", () => {
  it("cria o diretório pai, retorna o resumo e fecha a conexão", () => {
    const databasePath = path.join(root, "aninhado", "profundo", "crm.sqlite");
    const dir = path.join(root, "migrations");
    writeMigration(
      dir,
      "001_contacts_soft_delete.sql",
      `-- @applied-if: ${SOFT_DELETE_APPLIED_IF};\nALTER TABLE contacts ADD COLUMN is_active INTEGER NOT NULL DEFAULT 1;\n`,
    );
    const schemaFile = writeSchema(
      "CREATE TABLE contacts (id TEXT PRIMARY KEY, is_active INTEGER NOT NULL DEFAULT 1);\n",
    );

    const summary = runMigrationsFile({
      databasePath,
      migrationsDir: dir,
      schemaFile,
    });

    expect(summary.isNew).toBe(true);
    expect(summary.adopted).toEqual(["001"]);
    expect(fs.existsSync(databasePath)).toBe(true);

    const reopened = new Database(databasePath, { readonly: true });
    expect(
      reopened
        .prepare("SELECT version FROM schema_migrations ORDER BY version")
        .all(),
    ).toEqual([{ version: "001" }]);
    reopened.close();
  });
});

describe("CLI de migrations", () => {
  it("cria um banco novo e sai com código 0", () => {
    const databasePath = path.join(root, "cli", "crm.sqlite");

    const result = spawnSync(process.execPath, [migrateScript, databasePath], {
      encoding: "utf8",
      timeout: 60000,
    });

    expect(result.error).toBeUndefined();
    expect(result.status).toBe(0);
    expect(fs.existsSync(databasePath)).toBe(true);

    const db = new Database(databasePath, { readonly: true });
    expect(
      db
        .prepare("SELECT version FROM schema_migrations ORDER BY version")
        .all(),
    ).toEqual([
      { version: "001" },
      { version: "002" },
      { version: "003" },
      { version: "004" },
      { version: "005" },
      { version: "006" },
      { version: "007" },
      { version: "008" },
      { version: "009" },
      { version: "010" },
      { version: "011" },
      { version: "012" },
      { version: "013" },
      { version: "014" },
      { version: "015" },
      { version: "016" },
    ]);
    expect(tableExists(db, "app_settings")).toBe(true);
    expect(tableExists(db, "events")).toBe(true);
    expect(tableExists(db, "leads")).toBe(true);
    expect(tableExists(db, "companies")).toBe(true);
    expect(
      db.prepare("SELECT COUNT(*) AS total FROM lead_status_history").get(),
    ).toEqual({ total: 0 });
    db.close();
  });

  it("sai com código 1 e reporta versão desconhecida no stderr", () => {
    const databasePath = path.join(root, "cli", "crm.sqlite");
    fs.mkdirSync(path.dirname(databasePath), { recursive: true });
    const db = new Database(databasePath);
    db.exec(
      "CREATE TABLE clients (id TEXT PRIMARY KEY);" +
        "CREATE TABLE contacts (id TEXT PRIMARY KEY, client_id TEXT);" +
        "CREATE TABLE opportunities (id TEXT PRIMARY KEY);" +
        "CREATE TABLE tasks (id TEXT PRIMARY KEY);" +
        "CREATE TABLE schema_migrations (version TEXT PRIMARY KEY, name TEXT NOT NULL);" +
        "INSERT INTO schema_migrations (version, name) VALUES ('999', 'futura');",
    );
    db.close();

    const result = spawnSync(process.execPath, [migrateScript, databasePath], {
      encoding: "utf8",
      timeout: 60000,
    });

    expect(result.error).toBeUndefined();
    expect(result.status).toBe(1);
    expect(result.stderr).toMatch(/desconhecidas|versão mais nova/);
  });
});

describe("proteções de backup e de banco", () => {
  it("cria o backup antes de criar schema_migrations", () => {
    const file = databaseFile();
    const db = createExistingDatabase(file);
    const dir = path.join(root, "migrations");
    writeMigration(
      dir,
      "001_extra.sql",
      "ALTER TABLE contacts ADD COLUMN extra TEXT;\n",
    );

    const summary = migrateDatabase(db, {
      databasePath: file,
      migrationsDir: dir,
      schemaFile: writeSchema(),
    });

    expect(summary.backupPath).not.toBeNull();
    const backup = new Database(summary.backupPath as string, {
      readonly: true,
    });
    expect(tableExists(backup, "schema_migrations")).toBe(false);
    backup.close();
    expect(tableExists(db, "schema_migrations")).toBe(true);
    db.close();
  });

  it("informa o caminho do backup por callback antes de aplicar", () => {
    const file = databaseFile();
    const db = createExistingDatabase(file);
    const dir = path.join(root, "migrations");
    writeMigration(
      dir,
      "001_extra.sql",
      "ALTER TABLE contacts ADD COLUMN extra TEXT;\n",
    );
    const backups: string[] = [];

    const summary = migrateDatabase(db, {
      databasePath: file,
      migrationsDir: dir,
      schemaFile: writeSchema(),
      onBackup: (backupPath) => backups.push(backupPath),
    });

    expect(backups).toEqual([summary.backupPath]);
    db.close();
  });

  it("recusa arquivo que não é do CRM sem criar tabelas do CRM", () => {
    const file = databaseFile();
    const db = new Database(file);
    db.exec("CREATE TABLE outra_coisa (id TEXT);");
    const dir = path.join(root, "migrations");
    writeMigration(
      dir,
      "001_extra.sql",
      "CREATE TABLE nao_deveria_existir (id TEXT);\n",
    );

    expect(() =>
      migrateDatabase(db, {
        databasePath: file,
        migrationsDir: dir,
        schemaFile: writeSchema(),
      }),
    ).toThrow(/não parece ser um banco do CRM/);
    expect(tableExists(db, "clients")).toBe(false);
    expect(tableExists(db, "schema_migrations")).toBe(false);
    expect(tableExists(db, "nao_deveria_existir")).toBe(false);
    db.close();
  });

  it("recusa arquivo que não é do CRM em runMigrationsFile e na CLI", () => {
    const databasePath = path.join(root, "estranho", "banco.sqlite");
    fs.mkdirSync(path.dirname(databasePath), { recursive: true });
    const db = new Database(databasePath);
    db.exec("CREATE TABLE outra_coisa (id TEXT);");
    db.close();
    const dir = path.join(root, "migrations");
    writeMigration(
      dir,
      "001_extra.sql",
      "CREATE TABLE nao_deveria_existir (id TEXT);\n",
    );
    const options = {
      databasePath,
      migrationsDir: dir,
      schemaFile: writeSchema(),
    };

    expect(() => runMigrationsFile(options)).toThrow(
      /não parece ser um banco do CRM/,
    );

    const result = spawnSync(process.execPath, [migrateScript, databasePath], {
      encoding: "utf8",
      timeout: 60000,
    });
    expect(result.error).toBeUndefined();
    expect(result.status).toBe(1);
    expect(result.stderr).toMatch(/não parece ser um banco do CRM/);

    const reopened = new Database(databasePath, { readonly: true });
    expect(tableExists(reopened, "clients")).toBe(false);
    reopened.close();
  });

  it("cita a migration quando o @applied-if tem SQL inválido", () => {
    const file = databaseFile();
    const db = createExistingDatabase(file);
    const dir = path.join(root, "migrations");
    writeMigration(
      dir,
      "001_quebrada.sql",
      "-- @applied-if: SELECT 1 FROM tabela_inexistente;\nCREATE TABLE criada (id TEXT);\n",
    );

    expect(() =>
      migrateDatabase(db, {
        databasePath: file,
        migrationsDir: dir,
        schemaFile: writeSchema(),
      }),
    ).toThrow(/migration 001 \(001_quebrada\.sql\)/);
    expect(tableExists(db, "criada")).toBe(false);
    db.close();
  });

  it("recusa o backup quando o checkpoint WAL fica ocupado", () => {
    const file = databaseFile();
    const db = createExistingDatabase(file);
    const realPragma = db.pragma.bind(db);
    const patched = db as unknown as {
      pragma: (source: string, options?: unknown) => unknown;
    };
    patched.pragma = (source, options) =>
      source.startsWith("wal_checkpoint")
        ? [{ busy: 1, log: 0, checkpointed: 0 }]
        : realPragma(source, options as never);
    const dir = path.join(root, "migrations");
    writeMigration(
      dir,
      "001_extra.sql",
      "ALTER TABLE contacts ADD COLUMN extra TEXT;\n",
    );

    expect(() =>
      migrateDatabase(db, {
        databasePath: file,
        migrationsDir: dir,
        schemaFile: writeSchema(),
      }),
    ).toThrow(/banco está em uso por outro processo/);
    expect(backupFiles(path.dirname(file))).toHaveLength(0);
    expect(columnExists(db, "contacts", "extra")).toBe(false);
    db.close();
  });
});
