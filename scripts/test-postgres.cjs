#!/usr/bin/env node
const { spawnSync } = require("node:child_process");
const { readdirSync } = require("node:fs");
const { constants } = require("node:os");
const path = require("node:path");

const LOCAL_URL = "postgres://test:test@127.0.0.1:55432/crm_test";
const CI_URL = "postgres://test:test@127.0.0.1:5432/crm_test";

function assertTestUrl(value, ci = false) {
  let parsed;
  try {
    parsed = new URL(value);
  } catch {
    throw new Error("CRM_TEST_POSTGRES_URL deve ser uma URL PostgreSQL de teste válida.");
  }
  const expected = new URL(ci ? CI_URL : LOCAL_URL);
  if (
    !["postgres:", "postgresql:"].includes(parsed.protocol) ||
    parsed.hostname !== expected.hostname ||
    parsed.port !== expected.port ||
    parsed.username !== "test" ||
    parsed.password !== "test" ||
    parsed.pathname !== "/crm_test" ||
    parsed.search ||
    parsed.hash
  ) {
    throw new Error(
      `Testes destrutivos exigem o banco crm_test do serviço isolado (${expected.hostname}:${expected.port}, usuário test).`,
    );
  }
}

function run(command, args, env) {
  const result = spawnSync(command, args, { stdio: "inherit", env });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    const error = new Error(`${command} falhou (${result.signal || result.status}).`);
    error.exitCode = result.signal ? 128 + constants.signals[result.signal] : (result.status ?? 1);
    throw error;
  }
}

async function main({
  argv = process.argv,
  env: parentEnv = process.env,
  runCommand = run,
  resetSchema,
  testFiles,
  logError = console.error,
} = {}) {
  const ci = argv[2] === "--ci";
  if (argv.length > (ci ? 3 : 2)) {
    throw new Error("Uso: npm run test:postgres [-- --ci]");
  }
  if (ci && parentEnv.GITHUB_ACTIONS !== "true") {
    throw new Error("--ci só pode ser usado no GitHub Actions com serviço de teste.");
  }
  const url = parentEnv.CRM_TEST_POSTGRES_URL || (ci ? CI_URL : LOCAL_URL);
  assertTestUrl(url, ci);
  const env = {
    ...parentEnv,
    CRM_TEST_POSTGRES_URL: url,
    CRM_TEST_POSTGRES_DISPOSABLE: "1",
  };
  // Mesmo um teste interrompido pode deixar o schema legado incompleto.
  // Limpa apenas a instância dedicada, antes de executar cada grupo.
  const { Client } = require("pg");
  async function resetTestSchema() {
    const client = new Client({ connectionString: url });
    await client.connect();
    try {
      const identity = await client.query(
        "SELECT current_database() AS db, current_user AS username",
      );
      if (identity.rows[0].db !== "crm_test" || identity.rows[0].username !== "test") {
        throw new Error("Conexão recusada: banco ou usuário não é o serviço de teste.");
      }
      await client.query("DROP SCHEMA public CASCADE; CREATE SCHEMA public;");
    } finally {
      await client.end();
    }
  }
  let interrupted = 0;
  const onSigint = () => { interrupted = 130; };
  const onSigterm = () => { interrupted = 143; };
  if (!ci) {
    process.on("SIGINT", onSigint);
    process.on("SIGTERM", onSigterm);
  }
  try {
    if (!ci) runCommand("docker", ["compose", "up", "-d", "--wait", "postgres-test"], parentEnv);
    if (interrupted) throw Object.assign(new Error("Testes interrompidos."), { exitCode: interrupted });
    const vitest = path.join(__dirname, "..", "node_modules", "vitest", "vitest.mjs");
    const repoTests = path.join(__dirname, "..", "src/lib/repositories/postgres");
    for (const file of testFiles ?? readdirSync(repoTests).filter((name) => name.endsWith(".integration.test.ts"))) {
      await (resetSchema ?? resetTestSchema)();
      if (interrupted) throw Object.assign(new Error("Testes interrompidos."), { exitCode: interrupted });
      runCommand(process.execPath, [vitest, "run", path.join(repoTests, file)], env);
      if (interrupted) throw Object.assign(new Error("Testes interrompidos."), { exitCode: interrupted });
    }
    await (resetSchema ?? resetTestSchema)();
    if (interrupted) throw Object.assign(new Error("Testes interrompidos."), { exitCode: interrupted });
    runCommand(process.execPath, [vitest, "run", "src/lib/postgres-migrate.test.ts"], env);
    if (interrupted) throw Object.assign(new Error("Testes interrompidos."), { exitCode: interrupted });
  } finally {
    try {
      // Remove somente o serviço descartável; nunca use `down`, que afetaria postgres.
      if (!ci) runCommand("docker", ["compose", "rm", "-s", "-f", "postgres-test"], parentEnv);
    } catch (error) {
      logError(`Não foi possível remover postgres-test: ${error instanceof Error ? error.message : String(error)}`);
    } finally {
      if (!ci) {
        process.off("SIGINT", onSigint);
        process.off("SIGTERM", onSigterm);
      }
    }
  }
}

if (require.main === module) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = error.exitCode ?? 1;
  });
}

module.exports = { assertTestUrl, main };
