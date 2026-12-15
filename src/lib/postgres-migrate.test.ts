import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const require = createRequire(import.meta.url);
const pgMigrations = require("../../database/postgresql/migrate.cjs") as {
  MIGRATION_PATTERN: RegExp;
  listMigrations: (dir: string) => Array<{
    version: string;
    name: string;
    filename: string;
    sql: string;
    appliedIf: string | null;
  }>;
  readAppliedIf: (sql: string) => string | null;
  migrate: (
    connectionString: string,
    ClientClass?: new (options: { connectionString: string }) => {
      connect: () => Promise<void>;
      end: () => Promise<void>;
      query: (
        sql: string,
        values?: unknown[],
      ) => Promise<{ rows: Array<Record<string, unknown>> }>;
    },
  ) => Promise<{
    isNew: boolean;
    applied: string[];
    adopted: string[];
  }>;
};
const { listMigrations, readAppliedIf, migrate } = pgMigrations;

let root: string;

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "crm-pg-migrate-test-"));
});

afterEach(() => {
  fs.rmSync(root, { recursive: true, force: true });
});

type FakePostgresState = {
  tables: string[];
  versions: string[];
  publicRelations: string[];
  canonicalSchema: boolean;
  queries: string[];
  insertedVersions: string[];
  createdMigrationTable: boolean;
  rolledBack: boolean;
  taskEntityLinksMigrationApplied: boolean;
  initInstalledTaskLinkTriggers: boolean;
  leadHistoryColumnsPresent: boolean;
  leads: Array<{
    id: string;
    status: string;
    disqualificationReason: string | null;
    createdAt: string;
  }>;
  leadStatusHistory: Array<{
    leadId: string;
    fromStatus: string | null;
    toStatus: string;
    changedAt: string;
    eventOrder: number;
    disqualificationReasonSnapshot: string | null;
  }>;
};

function fakePostgresClient(state: FakePostgresState) {
  return class {
    constructor(_options: { connectionString: string }) {}

    async connect() {}

    async end() {}

    async query(sql: string, values: unknown[] = []) {
      state.queries.push(sql);
      if (sql.includes("CREATE TABLE IF NOT EXISTS lead_contacts")) state.tables.push("lead_contacts");
      if (sql.startsWith("SELECT 1 WHERE EXISTS") && sql.includes("table_name = 'lead_contacts'")) {
        return { rows: state.tables.includes("lead_contacts") ? [{}] : [] };
      }
      if (sql.startsWith("SELECT 1 WHERE EXISTS")) {
        return { rows: state.canonicalSchema ? [{}] : [] };
      }
      if (sql.startsWith("SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'companies' AND column_name = 'description'")) {
        return { rows: state.canonicalSchema ? [{}] : [] };
      }
      if (sql.startsWith("SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'opportunities' AND column_name = 'recurring_revenue'")) {
        return { rows: state.canonicalSchema ? [{}] : [] };
      }
      if (sql.startsWith("SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'tasks' AND column_name = 'status_changed_at'")) {
        return { rows: state.canonicalSchema ? [{}] : [] };
      }
      if (sql.startsWith("SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'tasks' AND column_name = 'responsible'")) {
        return { rows: state.canonicalSchema ? [{}] : [] };
      }
      if (
        sql.startsWith(
          "SELECT 1 WHERE (SELECT COUNT(*) FROM information_schema.columns",
        )
      ) {
        return { rows: state.leadHistoryColumnsPresent ? [{}] : [] };
      }
      if (sql.startsWith("SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'lead_contacts'")) {
        return { rows: state.tables.includes("lead_contacts") ? [{}] : [] };
      }
      if (
        sql.startsWith(
          "SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = $1",
        )
      ) {
        return {
          rows: state.tables.includes(String(values[0])) ? [{}] : [],
        };
      }
      if (sql.startsWith("SELECT version FROM schema_migrations")) {
        return { rows: state.versions.map((version) => ({ version })) };
      }
      if (sql.startsWith("SELECT c.relname AS relation_name")) {
        return {
          rows: state.publicRelations.map((relation_name) => ({
            relation_name,
          })),
        };
      }
      if (sql.startsWith("CREATE TABLE IF NOT EXISTS schema_migrations")) {
        state.createdMigrationTable = true;
        return { rows: [] };
      }
      if (sql.startsWith("INSERT INTO schema_migrations")) {
        state.insertedVersions.push(String(values[0]));
        return { rows: [] };
      }
      if (
        sql.includes("CREATE TABLE task_entity_links") &&
        sql.includes("INSERT INTO task_entity_links")
      ) {
        state.taskEntityLinksMigrationApplied = true;
        return { rows: [] };
      }
      if (
        sql.includes("CREATE TABLE IF NOT EXISTS leads") &&
        sql.includes("CREATE OR REPLACE FUNCTION task_entity_link_validate") &&
        sql.includes(
          "CREATE OR REPLACE FUNCTION task_contact_association_validate",
        )
      ) {
        state.tables.push("leads");
        state.initInstalledTaskLinkTriggers = true;
        return { rows: [] };
      }
      if (sql.includes("CREATE TABLE lead_status_history (")) {
        if (state.tables.includes("lead_status_history")) {
          throw new Error('relation "lead_status_history" already exists');
        }
        const deploymentTimestamp = "2026-12-09T12:00:00.000Z";
        state.leadStatusHistory.push(
          ...state.leads.map((lead) => ({
            leadId: lead.id,
            fromStatus: null,
            toStatus: lead.status,
            changedAt: deploymentTimestamp,
            eventOrder: 1,
            disqualificationReasonSnapshot:
              lead.status === "Desqualificado"
                ? lead.disqualificationReason
                : null,
          })),
        );
        state.leadHistoryColumnsPresent = true;
        return { rows: [] };
      }
      if (sql.includes("CREATE TABLE IF NOT EXISTS lead_status_history")) {
        state.leadHistoryColumnsPresent = true;
      }
      if (sql === "ROLLBACK") {
        state.rolledBack = true;
        return { rows: [] };
      }
      if (sql.includes("ALTER TABLE clients RENAME TO companies")) {
        throw new Error('relation "clients" does not exist');
      }
      return { rows: [] };
    }
  };
}

function fakeState(
  overrides: Partial<FakePostgresState> = {},
): FakePostgresState {
  return {
    tables: [],
    versions: [],
    publicRelations: [],
    canonicalSchema: false,
    queries: [],
    insertedVersions: [],
    createdMigrationTable: false,
    rolledBack: false,
    taskEntityLinksMigrationApplied: false,
    initInstalledTaskLinkTriggers: false,
    leadHistoryColumnsPresent: false,
    leads: [],
    leadStatusHistory: [],
    ...overrides,
  };
}

describe("migrations PostgreSQL: listMigrations e readAppliedIf", () => {
  it("aplica 006 após as anteriores em banco legado e registra versão apenas após o DDL", async () => {
    const state = fakeState({
      tables: ["companies", "contacts", "leads", "schema_migrations"],
      versions: ["001", "002", "003", "004", "005"],
      publicRelations: ["companies", "contacts", "leads", "schema_migrations"],
    });
    const result = await migrate("postgres://unused", fakePostgresClient(state));
    expect(result.applied).toEqual(["006", "007", "008", "009", "010"]);
    expect(result.adopted).toEqual([]);
    const ddlIndex = state.queries.findIndex((sql) => sql.includes("ALTER TABLE contacts ADD COLUMN IF NOT EXISTS owner_name"));
    const insertIndex = state.queries.findIndex((sql) => sql.startsWith("INSERT INTO schema_migrations") && sql !== "");
    expect(ddlIndex).toBeGreaterThan(-1);
    expect(state.queries[ddlIndex]).toContain("CREATE TABLE IF NOT EXISTS lead_contacts");
    expect(insertIndex).toBeGreaterThan(ddlIndex);
    expect(state.insertedVersions).toEqual(["006", "007", "008", "009", "010"]);
  });

  it("exige as três preferências e a tabela antes de adotar 006", () => {
    const migration = listMigrations(path.resolve(process.cwd(), "database/postgresql/migrations"))
      .find(({ version }) => version === "006");
    expect(migration?.appliedIf).toContain("table_name = 'lead_contacts'");
    for (const field of ["owner_name", "do_not_send", "address_mode"]) {
      expect(migration?.appliedIf).toContain(`column_name = '${field}'`);
    }
  });

  it("não tenta adotar automaticamente a migration de histórico de leads", () => {
    const migration = listMigrations(
      path.resolve(process.cwd(), "database/postgresql/migrations"),
    ).find(({ version }) => version === "002");

    expect(migration).toBeDefined();
    expect(migration?.appliedIf).toBeNull();
  });

  it("extrai o @applied-if sem o ponto e vírgula final", () => {
    expect(
      readAppliedIf(
        "-- @applied-if: SELECT 1 FROM information_schema.tables WHERE table_name = 'companies';\nSELECT 1;\n",
      ),
    ).toBe(
      "SELECT 1 FROM information_schema.tables WHERE table_name = 'companies'",
    );
  });

  it("retorna null sem marcador e ignora marcador fora da primeira linha", () => {
    expect(readAppliedIf("SELECT 1;\n")).toBeNull();
    expect(
      readAppliedIf("-- comentário\n-- @applied-if: SELECT 1;\n"),
    ).toBeNull();
  });

  it("recusa marcador que não é SELECT/WITH", () => {
    expect(() =>
      readAppliedIf("-- @applied-if: DELETE FROM x;\nSELECT 1;\n"),
    ).toThrow(/SELECT ou WITH/);
  });

  it("lista as migrations versionadas em ordem numérica", () => {
    const dir = path.join(root, "migrations");
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, "002_segunda.sql"), "SELECT 1;\n");
    fs.writeFileSync(
      path.join(dir, "001_primeira.sql"),
      "-- @applied-if: SELECT 1 FROM information_schema.tables WHERE table_name = 'x';\nSELECT 1;\n",
    );
    fs.writeFileSync(path.join(dir, "README.md"), "# docs\n");

    const result = listMigrations(dir);
    expect(result.map((migration) => migration.version)).toEqual([
      "001",
      "002",
    ]);
    expect(result[0]).toMatchObject({
      name: "primeira",
      filename: "001_primeira.sql",
    });
    expect(result[0].appliedIf).toContain("information_schema.tables");
  });

  it("lança erro para versão duplicada", () => {
    const dir = path.join(root, "migrations");
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, "001_a.sql"), "SELECT 1;\n");
    fs.writeFileSync(path.join(dir, "001_b.sql"), "SELECT 1;\n");

    expect(() => listMigrations(dir)).toThrow(/duplicada/);
  });
});

describe("guardas do migrador PostgreSQL", () => {
  it("registra o schema novo como baseline sem executar migrations históricas", async () => {
    const state = fakeState({ canonicalSchema: true });

    const summary = await migrate(
      "postgres://unused",
      fakePostgresClient(state),
    );

    expect(summary).toEqual({
      isNew: true,
      applied: [],
      adopted: ["001", "002", "003", "004", "005", "006", "007", "008", "009", "010"],
    });
    expect(state.insertedVersions).toEqual(["001", "002", "003", "004", "005", "006", "007", "008", "009", "010"]);
    expect(state.leadStatusHistory).toEqual([]);
    expect(
      state.queries.some((sql) =>
        sql.includes("CREATE TABLE lead_status_history ("),
      ),
    ).toBe(false);
  });

  it("recusa schema public com objetos quando não há clients/companies", async () => {
    const state = fakeState({ publicRelations: ["foreign_table"] });

    await expect(
      migrate("postgres://unused", fakePostgresClient(state)),
    ).rejects.toThrow(/schema public já contém objetos/);
    expect(state.createdMigrationTable).toBe(false);
    expect(state.queries).not.toContain(
      expect.stringContaining("CREATE TABLE"),
    );
  });

  it("recusa downgrade antes de criar schema_migrations", async () => {
    const state = fakeState({
      tables: ["schema_migrations"],
      versions: ["999"],
      publicRelations: ["schema_migrations"],
    });

    await expect(
      migrate("postgres://unused", fakePostgresClient(state)),
    ).rejects.toThrow(/migrations desconhecidas \(999\)/);
    expect(state.createdMigrationTable).toBe(false);
    expect(state.queries.some((sql) => sql.startsWith("CREATE TABLE"))).toBe(
      false,
    );
  });

  it("adota somente o schema canônico completo; estado parcial falha sem registrar versão", async () => {
    const migration = listMigrations(
      path.resolve(process.cwd(), "database/postgresql/migrations"),
    )[0];
    expect(migration.appliedIf).toContain("table_name = 'companies'");
    for (const table of ["contacts", "opportunities", "tasks", "events"]) {
      expect(migration.appliedIf).toContain(
        `table_name = '${table}' AND column_name = 'company_id'`,
      );
      expect(migration.appliedIf).toContain(
        `table_name = '${table}' AND column_name = 'client_id'`,
      );
    }

    const canonical = fakeState({
      tables: ["companies", "contacts", "opportunities", "tasks", "events"],
      publicRelations: [
        "companies",
        "contacts",
        "opportunities",
        "tasks",
        "events",
      ],
      canonicalSchema: true,
      leadHistoryColumnsPresent: true,
    });
    const adopted = await migrate(
      "postgres://unused",
      fakePostgresClient(canonical),
    );
    expect(adopted.adopted).toEqual(["001", "007", "009", "010"]);
    expect(adopted.applied).toEqual(["002", "003", "004", "005", "006", "008"]);
    expect(canonical.insertedVersions).toEqual(["001", "002", "003", "004", "005", "006", "007", "008", "009", "010"]);

    const partial = fakeState({
      tables: ["companies", "contacts", "opportunities", "tasks", "events"],
      publicRelations: [
        "companies",
        "contacts",
        "opportunities",
        "tasks",
        "events",
      ],
      canonicalSchema: false,
    });
    await expect(
      migrate("postgres://unused", fakePostgresClient(partial)),
    ).rejects.toThrow(/migration 001.*clients.*does not exist/i);
    expect(partial.insertedVersions).toEqual([]);
    expect(partial.rolledBack).toBe(true);
  });

  it("não registra uma tabela parcial de histórico como migration aplicada", async () => {
    const state = fakeState({
      tables: ["companies", "leads", "schema_migrations", "lead_status_history"],
      versions: ["001"],
      publicRelations: [
        "companies",
        "leads",
        "schema_migrations",
        "lead_status_history",
      ],
      leads: [],
    });

    await expect(
      migrate("postgres://unused", fakePostgresClient(state)),
    ).rejects.toThrow(/relation "lead_status_history" already exists/i);
    expect(state.insertedVersions).toEqual([]);
    expect(state.rolledBack).toBe(true);
  });

  it("registra o status atual de cada lead com timestamp de implantação, sem inferir transições", async () => {
    const deploymentTimestamp = "2026-12-09T12:00:00.000Z";
    const existingLeads = [
      {
        id: "lead-new",
        status: "Novo",
        disqualificationReason: null,
        createdAt: "2020-01-02T03:04:05.000Z",
      },
      {
        id: "lead-qualified",
        status: "Qualificado",
        disqualificationReason: null,
        createdAt: "2021-02-03T04:05:06.000Z",
      },
      {
        id: "lead-disqualified",
        status: "Desqualificado",
        disqualificationReason: "Prazo",
        createdAt: "2022-03-04T05:06:07.000Z",
      },
    ];
    const state = fakeState({
      tables: [
        "companies",
        "contacts",
        "opportunities",
        "tasks",
        "events",
        "leads",
        "schema_migrations",
      ],
      versions: ["001"],
      publicRelations: [
        "companies",
        "contacts",
        "opportunities",
        "tasks",
        "events",
        "leads",
        "schema_migrations",
      ],
      leads: existingLeads,
    });

    const summary = await migrate(
      "postgres://unused",
      fakePostgresClient(state),
    );

    expect(summary.applied).toEqual(["002", "003", "004", "005", "006", "007", "008", "009", "010"]);
    expect(summary.adopted).toEqual([]);
    expect(state.insertedVersions).toEqual(["002", "003", "004", "005", "006", "007", "008", "009", "010"]);
    expect(state.leads).toEqual(existingLeads);
    expect(state.leadStatusHistory).toEqual([
      {
        leadId: "lead-new",
        fromStatus: null,
        toStatus: "Novo",
        changedAt: deploymentTimestamp,
        eventOrder: 1,
        disqualificationReasonSnapshot: null,
      },
      {
        leadId: "lead-qualified",
        fromStatus: null,
        toStatus: "Qualificado",
        changedAt: deploymentTimestamp,
        eventOrder: 1,
        disqualificationReasonSnapshot: null,
      },
      {
        leadId: "lead-disqualified",
        fromStatus: null,
        toStatus: "Desqualificado",
        changedAt: deploymentTimestamp,
        eventOrder: 1,
        disqualificationReasonSnapshot: "Prazo",
      },
    ]);
    expect(
      state.queries.some(
        (sql) =>
          sql.includes("INSERT INTO lead_status_history") &&
          sql.includes("FROM leads") &&
          sql.includes("clock_timestamp()"),
      ),
    ).toBe(true);
    expect(
      state.queries.find((sql) =>
        sql.includes("INSERT INTO lead_status_history"),
      ),
    ).toContain("disqualification_reason");
    expect(
      state.leadStatusHistory.every(
        (entry) =>
          entry.changedAt !==
          existingLeads.find((lead) => lead.id === entry.leadId)?.createdAt,
      ),
    ).toBe(true);
  });

  it("roda 003 sem Leads e deixa init.sql criar leads e triggers depois", async () => {
    const state = fakeState({
      tables: [
        "companies",
        "contacts",
        "opportunities",
        "tasks",
        "events",
        "schema_migrations",
      ],
      versions: ["001", "002"],
      publicRelations: [
        "companies",
        "contacts",
        "opportunities",
        "tasks",
        "events",
        "schema_migrations",
      ],
    });

    const summary = await migrate(
      "postgres://unused",
      fakePostgresClient(state),
    );

    expect(summary.applied).toEqual(["003", "004", "005", "006", "007", "008", "009", "010"]);
    // A migration 003 cria task_entity_links/task_contact_associations e faz o
    // backfill dos vínculos antigos, sem depender de leads.
    expect(state.taskEntityLinksMigrationApplied).toBe(true);
    // O init.sql, aplicado depois das migrations, cria leads e instala os
    // triggers de validação/guarda dos vínculos.
    expect(state.initInstalledTaskLinkTriggers).toBe(true);
    expect(state.tables).toContain("leads");

    const migrationIndex = state.queries.findIndex((sql) =>
      sql.includes("INSERT INTO task_entity_links"),
    );
    const initIndex = state.queries.findIndex(
      (sql) =>
        sql.includes("CREATE TABLE IF NOT EXISTS leads") &&
        sql.includes("CREATE OR REPLACE FUNCTION task_entity_link_validate") &&
        sql.includes(
          "CREATE OR REPLACE FUNCTION task_contact_association_validate",
        ),
    );
    expect(migrationIndex).toBeGreaterThan(-1);
    expect(initIndex).toBeGreaterThan(migrationIndex);
  });
});

// Teste real contra PostgreSQL, executado somente quando a variável aponta para
// um banco explicitamente descartável. Exemplo:
//   CRM_TEST_POSTGRES_DISPOSABLE=1 \
//   CRM_TEST_POSTGRES_URL=postgres://test:test@127.0.0.1:55432/crm_test \
//     npx vitest run src/lib/postgres-migrate.test.ts
const testUrl = process.env.CRM_TEST_POSTGRES_URL;
const disposablePostgres = process.env.CRM_TEST_POSTGRES_DISPOSABLE === "1";
const uuidV4Pattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const LEGACY_SCHEMA = `
  CREATE TABLE clients (
    id TEXT PRIMARY KEY,
    company_name TEXT NOT NULL,
    is_active INTEGER NOT NULL DEFAULT 1
  );
  CREATE INDEX clients_company_name_idx ON clients(company_name);
  CREATE TABLE contacts (
    id TEXT PRIMARY KEY,
    client_id TEXT NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
    full_name TEXT NOT NULL,
    is_active INTEGER NOT NULL DEFAULT 1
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
  CREATE UNIQUE INDEX opportunities_id_client_id_uidx ON opportunities(id, client_id);
  CREATE TABLE tasks (
    id TEXT PRIMARY KEY,
    contact_type TEXT NOT NULL,
    subject TEXT NOT NULL,
    scheduled_at TEXT NOT NULL,
    client_id TEXT NOT NULL REFERENCES clients(id) ON DELETE RESTRICT,
    contact_id TEXT NOT NULL,
    CONSTRAINT task_contact_client_fk FOREIGN KEY (contact_id, client_id)
      REFERENCES contacts(id, client_id) ON DELETE RESTRICT
  );
  CREATE INDEX tasks_client_id_idx ON tasks(client_id);
  CREATE TABLE events (
    id TEXT PRIMARY KEY,
    client_id TEXT NOT NULL REFERENCES clients(id) ON DELETE RESTRICT,
    opportunity_id TEXT,
    contact_id TEXT,
    event_type TEXT NOT NULL,
    title TEXT NOT NULL,
    occurred_at TEXT NOT NULL,
    is_origin INTEGER NOT NULL DEFAULT 0,
    CONSTRAINT event_contact_client_fk FOREIGN KEY (contact_id, client_id)
      REFERENCES contacts(id, client_id) ON DELETE RESTRICT,
    CONSTRAINT event_opportunity_client_fk FOREIGN KEY (opportunity_id, client_id)
      REFERENCES opportunities(id, client_id) ON DELETE RESTRICT
  );
  CREATE INDEX events_client_id_idx ON events(client_id, occurred_at DESC);
`;

describe.runIf(Boolean(testUrl) && disposablePostgres)(
  "migrations PostgreSQL reais",
  () => {
    const { Client } = require("pg") as typeof import("pg");

    async function dropCrmTables(client: import("pg").Client) {
      // O schema criado pela migration contém também tabelas auxiliares. Cada
      // caso precisa começar com public vazio para testar o caminho legado.
      const { assertTestUrl } = require("../../scripts/test-postgres.cjs");
      assertTestUrl(testUrl, process.env.GITHUB_ACTIONS === "true");
      await client.query("DROP SCHEMA public CASCADE; CREATE SCHEMA public;");
    }

    it("migration 010 normaliza tarefas e preserva cancelamento e vínculos", async () => {
      const client = new Client({ connectionString: testUrl });
      await client.connect();
      try {
        await dropCrmTables(client);
        await migrate(testUrl as string);
        // Simula o esquema imediatamente anterior à migration, somente neste banco descartável.
        await client.query(`
          DELETE FROM schema_migrations WHERE version = '010';
          ALTER TABLE tasks DROP COLUMN responsible;
          INSERT INTO companies (id, company_name) VALUES ('company-test', 'Empresa de teste');
          INSERT INTO tasks (id, contact_type, subject, scheduled_at, status, status_changed_at)
          VALUES ('task-legacy', 'email', 'Legada', '2026-12-10T12:00:00.000Z',
                  'Cancelada', '2026-12-10T14:00:00.000Z');
          INSERT INTO task_entity_links (task_id, entity_type, entity_id)
          VALUES ('task-legacy', 'company', 'company-test');
        `);
        await expect(migrate(testUrl as string)).resolves.toMatchObject({ applied: ["010"] });
        const result = await client.query(`
          SELECT t.contact_type, t.responsible, t.status, t.status_changed_at, l.entity_id
          FROM tasks t JOIN task_entity_links l ON l.task_id = t.id
          WHERE t.id = 'task-legacy'
        `);
        expect(result.rows).toEqual([{
          contact_type: "Tarefa", responsible: null, status: "Cancelada",
          status_changed_at: "2026-12-10T14:00:00.000Z", entity_id: "company-test",
        }]);
        await expect(migrate(testUrl as string)).resolves.toMatchObject({ applied: [], adopted: [] });
      } finally {
        await client.end();
      }
    });

    it("renomeia clients para companies preservando dados e FKs", async () => {
      const client = new Client({ connectionString: testUrl });
      await client.connect();
      await dropCrmTables(client);
      await client.query(LEGACY_SCHEMA);
      await client.query(
        "INSERT INTO clients (id, company_name) VALUES ('c1', 'Acme')",
      );
      await client.query(
        "INSERT INTO contacts (id, client_id, full_name) VALUES ('p1', 'c1', 'Ana')",
      );
      await client.query(
        "INSERT INTO opportunities (id, name, client_id, contact_id, status) VALUES ('o1', 'Projeto', 'c1', 'p1', 'Em andamento')",
      );
      await client.end();

      const summary = await migrate(testUrl as string);
      expect(summary.applied).toEqual(["001", "002", "003", "004", "005", "006", "007", "008", "009", "010"]);

      const verify = new Client({ connectionString: testUrl });
      await verify.connect();
      const tables = await verify.query(
        "SELECT table_name FROM information_schema.tables WHERE table_schema = 'public'",
      );
      const names = tables.rows.map((row) => row.table_name);
      expect(names).toContain("companies");
      expect(names).not.toContain("clients");
      expect(names).toContain("leads");
      expect(names).toContain("lead_contacts");
      expect(names).toContain("lead_status_history");

      const columns = await verify.query(
        "SELECT column_name FROM information_schema.columns WHERE table_name = 'contacts'",
      );
      const contactColumns = columns.rows.map((row) => row.column_name);
      expect(contactColumns).toContain("company_id");
      expect(contactColumns).not.toContain("client_id");

      const company = await verify.query(
        "SELECT id, company_name FROM companies WHERE id = 'c1'",
      );
      expect(company.rows[0].company_name).toBe("Acme");

      // Reaplicação é idempotente (nenhuma migration pendente).
      const second = await migrate(testUrl as string);
      expect(second.applied).toEqual([]);
      await verify.end();
    });

    it("aplica preferências de contacts em legado sem leads e cria tabelas de leads no init", async () => {
      const client = new Client({ connectionString: testUrl });
      await client.connect();
      try {
        await dropCrmTables(client);
        await client.query(LEGACY_SCHEMA);
        const summary = await migrate(testUrl as string);
        expect(summary.applied).toContain("006");

        const tables = await client.query(
          "SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' AND table_name IN ('leads', 'lead_contacts') ORDER BY table_name",
        );
        expect(tables.rows.map((row) => row.table_name)).toEqual(["lead_contacts", "leads"]);

        const columns = await client.query(
          "SELECT column_name FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'contacts' AND column_name IN ('owner_name', 'do_not_send', 'address_mode') ORDER BY column_name",
        );
        expect(columns.rows.map((row) => row.column_name)).toEqual(["address_mode", "do_not_send", "owner_name"]);

        const index = await client.query(
          "SELECT indexname FROM pg_indexes WHERE schemaname = 'public' AND tablename = 'lead_contacts' AND indexname = 'lead_contacts_lead_id_idx'",
        );
        expect(index.rows).toHaveLength(1);
      } finally {
        await client.end();
      }
    });

    it("cria baseline com UUID válido ao migrar leads existentes", async () => {
      const client = new Client({ connectionString: testUrl });
      await client.connect();
      await dropCrmTables(client);
      await client.query(LEGACY_SCHEMA);
      await client.query(`
        CREATE TABLE leads (
          id TEXT PRIMARY KEY,
          company_name TEXT NOT NULL,
          status TEXT NOT NULL,
          disqualification_reason TEXT,
          opportunity_id TEXT,
          updated_at TEXT NOT NULL
        );
        INSERT INTO leads
          (id, company_name, status, disqualification_reason, updated_at)
        VALUES
          ('lead-existing', 'Empresa de teste', 'Desqualificado', 'Prazo',
           '2026-01-01T00:00:00.000Z');
      `);
      await client.end();

      const summary = await migrate(testUrl as string);
      expect(summary.applied).toEqual(["001", "002", "003", "004", "005", "006", "007", "008", "009", "010"]);

      const verify = new Client({ connectionString: testUrl });
      await verify.connect();
      const leadContacts = await verify.query(
        "SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'lead_contacts'",
      );
      expect(leadContacts.rows).toHaveLength(1);
      const history = await verify.query(
        `SELECT id, from_status, to_status, disqualification_reason_snapshot
         FROM lead_status_history WHERE lead_id = $1`,
        ["lead-existing"],
      );
      expect(history.rows).toHaveLength(1);
      expect(history.rows[0]).toMatchObject({
        from_status: null,
        to_status: "Desqualificado",
        disqualification_reason_snapshot: "Prazo",
      });
      expect(history.rows[0].id).toMatch(uuidV4Pattern);
      await verify.end();
    });

    it("aplica baseline em banco novo sem executar o DDL histórico", async () => {
      const client = new Client({ connectionString: testUrl });
      await client.connect();
      await dropCrmTables(client);
      await client.end();

      const summary = await migrate(testUrl as string);
      expect(summary.isNew).toBe(true);
      expect(summary.applied).toEqual([]);
      expect(summary.adopted).toEqual(["001", "002", "003", "004", "005", "006", "007", "008", "009", "010"]);

      const verify = new Client({ connectionString: testUrl });
      await verify.connect();
      const tables = await verify.query(
        "SELECT table_name FROM information_schema.tables WHERE table_schema = 'public'",
      );
      const names = tables.rows.map((row) => row.table_name);
      expect(names).toContain("companies");
      expect(names).not.toContain("clients");
      await verify.end();
    });

    it("preserva e valida a empresa da associação de contato legado", async () => {
      const client = new Client({ connectionString: testUrl });
      await client.connect();
      await dropCrmTables(client);
      await client.query(LEGACY_SCHEMA);
      await client.query(`
        INSERT INTO clients (id, company_name) VALUES ('company-1', 'Teste 1');
        INSERT INTO clients (id, company_name) VALUES ('company-2', 'Teste 2');
        INSERT INTO contacts (id, client_id, full_name)
          VALUES ('contact-1', 'company-1', 'Contato 1'),
                 ('contact-2', 'company-2', 'Contato 2');
        INSERT INTO tasks
          (id, contact_type, subject, scheduled_at, client_id, contact_id)
          VALUES ('task-legacy', 'email', 'Legada',
                  '2026-12-10T12:00:00.000Z', 'company-1', 'contact-1');
      `);
      await client.end();

      const summary = await migrate(testUrl as string);
      expect(summary.applied).toEqual(["001", "002", "003", "004", "005", "006", "007", "008", "009", "010"]);

      const verify = new Client({ connectionString: testUrl });
      await verify.connect();
      const backfilled = await verify.query(
        `SELECT association.contact_id, link.entity_type, link.entity_id, task.contact_type, task.responsible
         FROM task_contact_associations association
         JOIN task_entity_links link ON link.task_id = association.task_id
         JOIN tasks task ON task.id = association.task_id
         WHERE association.task_id = 'task-legacy'`,
      );
      expect(backfilled.rows).toEqual([
        {
          contact_id: "contact-1",
          entity_type: "company",
          entity_id: "company-1",
          contact_type: "Tarefa",
          responsible: null,
        },
      ]);

      await verify.query(`
        INSERT INTO tasks (id, contact_type, subject, scheduled_at)
          VALUES ('task-valid', 'email', 'Valida', '2026-12-10T12:00:00.000Z'),
                 ('task-no-contact', 'email', 'Sem contato', '2026-12-10T12:00:00.000Z'),
                 ('task-mismatch', 'email', 'Incompatível', '2026-12-10T12:00:00.000Z');
        INSERT INTO task_entity_links (task_id, entity_type, entity_id)
          VALUES ('task-valid', 'company', 'company-1'),
                 ('task-no-contact', 'company', 'company-2'),
                 ('task-mismatch', 'company', 'company-2');
        INSERT INTO task_contact_associations (task_id, contact_id)
          VALUES ('task-valid', 'contact-1');
      `);

      await expect(
        verify.query(
          `INSERT INTO task_contact_associations (task_id, contact_id)
           VALUES ('task-mismatch', 'contact-1')`,
        ),
      ).rejects.toThrow(/must match task company context/i);
      await expect(
        verify.query(
          "UPDATE task_contact_associations SET contact_id = 'contact-2' WHERE task_id = 'task-valid'",
        ),
      ).rejects.toThrow(/must match task company context/i);
      await expect(
        verify.query(
          "UPDATE task_entity_links SET entity_id = 'company-2' WHERE task_id = 'task-valid'",
        ),
      ).rejects.toThrow(/conflicts with associated contact company/i);
      await expect(
        verify.query(
          "UPDATE task_entity_links SET entity_type = 'contact', entity_id = 'contact-1' WHERE task_id = 'task-valid'",
        ),
      ).rejects.toThrow(/conflicts with associated contact company/i);
      await expect(
        verify.query(
          "UPDATE contacts SET company_id = 'company-2' WHERE id = 'contact-1'",
        ),
      ).rejects.toThrow(/contact company conflicts with task association/i);

      const companyContextWithoutAssociation = await verify.query(
        "SELECT COUNT(*)::int AS total FROM task_contact_associations WHERE task_id = 'task-no-contact'",
      );
      expect(companyContextWithoutAssociation.rows).toEqual([{ total: 0 }]);
      await verify.end();
    });
  },
);
