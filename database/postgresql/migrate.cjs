#!/usr/bin/env node
// Aplica o schema PostgreSQL (database/postgresql/init.sql) e as migrations
// versionadas de database/postgresql/migrations em um banco existente.
//
// Comportamento (espelha database/migrate.cjs do SQLite):
// - Banco novo (sem `companies` nem `clients`): aplica o init.sql completo e
//   registra todas as migrations como baseline, sem executar o DDL histórico.
// - Banco existente: aplica as migrations pendentes em ordem, registra cada uma
//   em schema_migrations e, por fim, reaplica o init.sql (idempotente), que
//   também serve para bancos novos.
// - Cada migration roda dentro de BEGIN/COMMIT/ROLLBACK; uma falha interrompe o
//   processo sem registrar a versão.
// - O marcador `-- @applied-if: <SELECT>` na primeira linha permite adotar a
//   migration quando o efeito já existe no banco (idempotência).
//
// Uso:
//   CRM_POSTGRES_URL=postgres://usuario:senha@host:porta/banco \
//     npm run db:migrate:postgres

const fs = require("node:fs");
const path = require("node:path");
const { Client } = require("pg");

const envVar = "CRM_POSTGRES_URL";
const schemaFile = path.join(__dirname, "init.sql");
const migrationsDir = path.join(__dirname, "migrations");

// Formato append-only: NNN_nome_em_snake_case.sql.
const MIGRATION_PATTERN = /^(\d{3})_([a-z0-9_]+)\.sql$/;

const SCHEMA_MIGRATIONS_SQL = `CREATE TABLE IF NOT EXISTS schema_migrations (
  version TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  applied_at TEXT NOT NULL DEFAULT to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
)`;

function fail(message) {
  console.error(message);
  process.exit(1);
}

function readAppliedIf(sql) {
  const firstLine = sql.replace(/^\uFEFF/, "").split(/\r?\n/, 1)[0];
  const match = /^-- @applied-if:[ \t]*(.*)$/.exec(firstLine);
  if (!match) return null;
  const appliedIf = match[1].trim().replace(/;\s*$/, "").trim();
  if (!appliedIf) return null;
  if (!/^(select|with)\b/i.test(appliedIf)) {
    throw new Error(
      "@applied-if deve começar com SELECT ou WITH (consulta somente leitura).",
    );
  }
  return appliedIf;
}

function readInitMetadata(sql) {
  const metadata = { initSupersedes: [], initChecks: [] };
  const lines = sql.replace(/^\uFEFF/, "").split(/\r?\n/);
  for (const line of lines) {
    if (!line.trim()) continue;
    if (!line.startsWith("--")) break;

    const supersedesMatch = /^-- @init-supersedes:[ \t]*(.*)$/.exec(line);
    if (supersedesMatch) {
      const versions = supersedesMatch[1]
        .split(",")
        .map((version) => version.trim());
      if (
        versions.some((version) => !/^\d{3}$/.test(version)) ||
        new Set(versions).size !== versions.length
      ) {
        throw new Error(
          "@init-supersedes deve conter versões de migration de três dígitos, separadas por vírgula.",
        );
      }
      metadata.initSupersedes.push(...versions);
      continue;
    }

    const checkMatch = /^-- @init-check:[ \t]*(.*)$/.exec(line);
    if (checkMatch) {
      const initCheck = checkMatch[1].trim().replace(/;\s*$/, "").trim();
      if (!/^(select|with)\b/i.test(initCheck)) {
        throw new Error("@init-check deve começar com SELECT ou WITH.");
      }
      metadata.initChecks.push(initCheck);
    }
  }
  return metadata;
}

function listMigrations(dir) {
  if (!fs.existsSync(dir)) return [];
  const migrations = [];
  const seen = new Map();
  for (const file of fs.readdirSync(dir, { withFileTypes: true })) {
    if (!file.isFile()) continue;
    const match = MIGRATION_PATTERN.exec(file.name);
    if (!match) continue;
    const [, version, name] = match;
    if (seen.has(version)) {
      throw new Error(
        `Versão de migration duplicada: ${version} (${seen.get(version)} e ${file.name}).`,
      );
    }
    seen.set(version, file.name);
    const sql = fs.readFileSync(path.join(dir, file.name), "utf8");
    try {
      migrations.push({
        version,
        name,
        filename: file.name,
        sql,
        appliedIf: readAppliedIf(sql),
        ...readInitMetadata(sql),
      });
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      throw new Error(`migration ${version} (${file.name}): ${detail}`, {
        cause: error,
      });
    }
  }
  return migrations.sort((a, b) => a.version.localeCompare(b.version));
}

async function tableExists(client, name) {
  const result = await client.query(
    "SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = $1",
    [name],
  );
  return result.rows.length > 0;
}

async function readRecordedVersions(client) {
  const hasTable = await tableExists(client, "schema_migrations");
  if (!hasTable) return [];
  const result = await client.query(
    "SELECT version FROM schema_migrations ORDER BY version",
  );
  return result.rows.map((row) => row.version);
}

async function readPublicRelations(client) {
  const result = await client.query(
    "SELECT c.relname AS relation_name " +
      "FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace " +
      "WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p', 'v', 'm', 'S', 'f') " +
      "ORDER BY c.relname",
  );
  return result.rows.map((row) => row.relation_name);
}

async function appliedIfHolds(client, appliedIf) {
  const result = await client.query(appliedIf);
  return result.rows.length > 0;
}

async function initCheckHolds(client, migration, initCheck) {
  try {
    const result = await client.query(initCheck);
    return result.rows.length > 0;
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    throw new Error(
      `migration ${migration.version} (${migration.filename}): ${detail}`,
      { cause: error },
    );
  }
}

async function migrate(connectionString, ClientClass = Client) {
  const client = new ClientClass({ connectionString });
  const schema = fs.readFileSync(schemaFile, "utf8");
  const migrations = listMigrations(migrationsDir);
  const migrationsByVersion = new Map(
    migrations.map((migration) => [migration.version, migration]),
  );

  await client.connect();
  try {
    const recordedVersions = await readRecordedVersions(client);
    const unknownVersions = recordedVersions.filter(
      (version) => !migrationsByVersion.has(version),
    );
    if (unknownVersions.length > 0) {
      throw new Error(
        `O banco foi criado por uma versão mais nova do CRM e possui migrations ` +
          `desconhecidas (${unknownVersions.join(", ")}). Atualize o CRM; este banco não foi alterado.`,
      );
    }

    const hasCompanies = await tableExists(client, "companies");
    const hasClients = await tableExists(client, "clients");
    const isNew = !hasCompanies && !hasClients;
    if (isNew) {
      const publicRelations = await readPublicRelations(client);
      if (publicRelations.length > 0) {
        throw new Error(
          `O schema public já contém objetos (${publicRelations.join(", ")}) sem as tabelas ` +
            "`companies` ou `clients`; recusando inicializar o CRM nesse banco.",
        );
      }
    }

    await client.query(SCHEMA_MIGRATIONS_SQL);

    const appliedSet = new Set(recordedVersions);
    const pending = migrations.filter(
      (migration) => !appliedSet.has(migration.version),
    );

    if (isNew) {
      // Banco novo: init.sql já representa o schema mais recente. As migrations
      // históricas apenas entram no registro (baseline), sem reexecutar DDL.
      await client.query("BEGIN");
      try {
        await client.query(schema);
        const initSupersedes = new Set(
          migrations.flatMap((migration) => migration.initSupersedes),
        );
        for (const migration of migrations) {
          if (
            migration.appliedIf &&
            !initSupersedes.has(migration.version) &&
            !(await appliedIfHolds(client, migration.appliedIf))
          ) {
            throw new Error(
              `database/postgresql/init.sql está desatualizado em relação à migration ${migration.version} ` +
              `(${migration.filename}).`,
            );
          }
          for (const initCheck of migration.initChecks) {
            if (!(await initCheckHolds(client, migration, initCheck))) {
              throw new Error(
                `database/postgresql/init.sql não satisfaz @init-check da migration ${migration.version} ` +
                  `(${migration.filename}).`,
              );
            }
          }
        }
        for (const migration of migrations) {
          await client.query(
            "INSERT INTO schema_migrations (version, name) VALUES ($1, $2)",
            [migration.version, migration.name],
          );
        }
        await client.query("COMMIT");
      } catch (error) {
        await client.query("ROLLBACK").catch(() => {});
        throw error;
      }
      return {
        isNew: true,
        applied: [],
        adopted: migrations.map((m) => m.version),
      };
    }

    const applied = [];
    const adopted = [];
    for (const migration of pending) {
      await client.query("BEGIN");
      try {
        if (
          migration.appliedIf &&
          (await appliedIfHolds(client, migration.appliedIf))
        ) {
          await client.query(
            "INSERT INTO schema_migrations (version, name) VALUES ($1, $2)",
            [migration.version, migration.name],
          );
          adopted.push(migration.version);
        } else {
          await client.query(migration.sql);
          await client.query(
            "INSERT INTO schema_migrations (version, name) VALUES ($1, $2)",
            [migration.version, migration.name],
          );
          applied.push(migration.version);
        }
        await client.query("COMMIT");
      } catch (error) {
        await client.query("ROLLBACK").catch(() => {});
        const detail = error instanceof Error ? error.message : String(error);
        throw new Error(
          `migration ${migration.version} (${migration.filename}): ${detail}`,
          {
            cause: error,
          },
        );
      }
    }

    // Migrations primeiro, schema atual depois (idempotente): init.sql pode
    // declarar índices/constraints sobre colunas que as migrations acabaram de criar.
    await client.query(schema);

    return { isNew: false, applied, adopted };
  } finally {
    await client.end().catch(() => {});
  }
}

async function main() {
  const connectionString = process.env[envVar];

  if (!connectionString) {
    fail(
      `${envVar} não está configurada. Defina a string de conexão PostgreSQL antes de rodar as migrations.`,
    );
  }

  try {
    const summary = await migrate(connectionString);
    if (summary.isNew) {
      console.log(
        `Banco novo: schema de init.sql aplicado; ${summary.adopted.length} migration(s) registrada(s) como baseline.`,
      );
    } else if (summary.applied.length === 0 && summary.adopted.length === 0) {
      console.log("Nenhuma migration pendente.");
    } else {
      if (summary.applied.length > 0) {
        console.log(`Migrations aplicadas: ${summary.applied.join(", ")}`);
      }
      if (summary.adopted.length > 0) {
        console.log(
          `Migrations adotadas (já refletidas no banco): ${summary.adopted.join(", ")}`,
        );
      }
    }
  } catch (error) {
    // Não imprime a string de conexão para não expor credenciais.
    const detail = error instanceof Error ? error.message : String(error);
    fail(`Falha ao aplicar o schema PostgreSQL: ${detail}`);
  }
}

if (require.main === module) {
  main();
}

module.exports = {
  MIGRATION_PATTERN,
  listMigrations,
  readAppliedIf,
  readInitMetadata,
  migrate,
};
