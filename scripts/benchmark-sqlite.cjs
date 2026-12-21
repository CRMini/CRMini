"use strict";

// Always uses an isolated in-memory database. Never open SQLITE_PATH or a CRM database.
const fs = require("node:fs");
const path = require("node:path");
const Database = require("better-sqlite3");

function main(args = process.argv.slice(2)) {
  const count = Number(args[0] ?? "1000");
  if (args.length > 1 || !/^[1-9]\d*$/.test(args[0] ?? "1000") || count > 20000) {
    throw new Error("Uso: node scripts/benchmark-sqlite.cjs [quantidade de tarefas: 1..20000]");
  }

  const db = new Database(":memory:");
  try {
    db.pragma("foreign_keys = ON");
    db.exec(fs.readFileSync(path.join(__dirname, "../database/init.sql"), "utf8"));
    const companies = Math.max(1, Math.ceil(count / 10));
    const insertCompany = db.prepare("INSERT INTO companies (id, company_name) VALUES (?, ?)");
    const insertContact = db.prepare("INSERT INTO contacts (id, company_id, full_name) VALUES (?, ?, ?)");
    const insertOpportunity = db.prepare(
      "INSERT INTO opportunities (id, name, company_id, contact_id, value, currency) VALUES (?, ?, ?, ?, ?, ?)",
    );
    const insertTask = db.prepare(
      "INSERT INTO tasks (id, contact_type, subject, scheduled_at) VALUES (?, 'Tarefa', 'Atividade sintética', ?)",
    );
    const linkTask = db.prepare(
      "INSERT INTO task_entity_links (task_id, entity_type, entity_id) VALUES (?, 'company', ?)",
    );
    const insertEvent = db.prepare(
      "INSERT INTO events (id, company_id, event_type, title, occurred_at) VALUES (?, ?, 'nota', 'Nota sintética', ?)",
    );
    db.transaction(() => {
      for (let i = 0; i < companies; i++) {
        const id = `company-${i}`;
        const contact = `contact-${i}`;
        insertCompany.run(id, `Empresa sintética ${i}`);
        insertContact.run(contact, id, `Contato sintético ${i}`);
        insertOpportunity.run(`opportunity-${i}`, `Projeto sintético ${i}`, id, contact, "1234.56", "BRL");
      }
      for (let i = 0; i < count; i++) {
        const company = `company-${i % companies}`;
        const date = `2026-10-${String(1 + (i % 28)).padStart(2, "0")}`;
        insertTask.run(`task-${i}`, `${date}T12:00:00.000Z`);
        linkTask.run(`task-${i}`, company);
        insertEvent.run(`event-${i}`, company, date);
      }
    })();
    db.exec("ANALYZE");

    const cases = {
      taskPage: {
        sql: `SELECT t.id, t.subject FROM tasks t
          JOIN task_entity_links link ON link.task_id = t.id
          WHERE t.scheduled_at >= ? AND t.scheduled_at < ?
            AND link.entity_type = 'company' AND link.entity_id = ?
          ORDER BY t.scheduled_at, t.id LIMIT 26 OFFSET 0`,
        args: ["2026-10-01T00:00:00.000Z", "2026-11-01T00:00:00.000Z", "company-0"],
      },
      eventTimeline: {
        sql: `SELECT e.id, e.title FROM events e
          WHERE e.is_active = 1 AND e.company_id = ?
          ORDER BY e.occurred_at DESC, e.created_at DESC, e.id DESC LIMIT 50`,
        args: ["company-0"],
      },
      dashboardCounts: {
        sql: `SELECT
          (SELECT COUNT(*) FROM contacts WHERE is_active = 1) AS contacts_count,
          (SELECT COUNT(*) FROM opportunities) AS opportunities_count,
          (SELECT COUNT(*) FROM opportunities WHERE status NOT IN ('Ganha','Perdida')) AS open_count`,
        args: [],
      },
    };
    const results = {};
    for (const [name, { sql, args: values }] of Object.entries(cases)) {
      const statement = db.prepare(sql);
      const plan = db.prepare(`EXPLAIN QUERY PLAN ${sql}`)
        .all(...values)
        .map(({ detail }) => detail);
      const sampleRows = statement.all(...values); // warm up and verify selected workload
      const started = process.hrtime.bigint();
      for (let i = 0; i < 20; i++) statement.all(...values);
      results[name] = {
        returnedRows: sampleRows.length,
        millisecondsPerRun: Number(process.hrtime.bigint() - started) / 20e6,
        plan,
      };
    }
    return { driver: "sqlite", database: ":memory:", tasks: count, companies, iterations: 20, results };
  } finally {
    db.close();
  }
}

if (require.main === module) {
  try {
    console.log(JSON.stringify(main(), null, 2));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}

module.exports = { main };
