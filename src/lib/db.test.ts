import { describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
  process.env.SQLITE_PATH = ":memory:";
});

import { getDb } from "./db";

describe("getDb", () => {
  it("reutiliza a mesma conexão entre chamadas", () => {
    expect(getDb()).toBe(getDb());
  });

  it("habilita verificação de chaves estrangeiras na conexão", () => {
    expect(getDb().pragma("foreign_keys", { simple: true })).toBe(1);
  });

  it("aplica o schema inicial com as tabelas do CRM", () => {
    const tables = getDb()
      .prepare(
        "SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name",
      )
      .all()
      .map((row) => (row as { name: string }).name);
    expect(tables).toEqual([
      "app_settings",
      "cities",
      "companies",
      "contacts",
      "countries",
      "events",
      "industries",
      "job_titles",
      "lead_contacts",
      "lead_sources",
      "lead_status_history",
      "leads",
      "opportunities",
      "opportunity_options",
      "schema_migrations",
      "segments",
      "task_contact_associations",
      "task_entity_links",
      "tasks",
    ]);
  });

  it("cria tasks sem colunas de contexto e instala validadores dos vínculos", () => {
    const db = getDb();
    const taskColumns = db
      .prepare("SELECT name FROM pragma_table_info('tasks') ORDER BY cid")
      .all()
      .map((row) => (row as { name: string }).name);

    expect(taskColumns).toEqual([
      "id",
      "contact_type",
      "subject",
      "description",
      "responsible",
      "scheduled_at",
      "duration_minutes",
      "status",
      "status_changed_at",
      "created_at",
      "updated_at",
    ]);
    expect(
      db
        .prepare(
          "SELECT name FROM sqlite_master WHERE type = 'trigger' AND name LIKE 'task_%' ORDER BY name",
        )
        .all(),
    ).not.toEqual([]);
  });

  it("aplica a integridade entre associação legada e empresa-context em SQLite", () => {
    const db = getDb();
    const taskIds = [
      "integrity-associated",
      "integrity-no-contact",
      "integrity-mismatch",
    ];
    db.exec(`
      INSERT INTO companies (id, company_name)
      VALUES ('integrity-company-1', 'Empresa teste 1'),
             ('integrity-company-2', 'Empresa teste 2');
      INSERT INTO contacts (id, company_id, full_name)
      VALUES ('integrity-contact-1', 'integrity-company-1', 'Contato teste 1'),
             ('integrity-contact-2', 'integrity-company-2', 'Contato teste 2');
    `);
    for (const id of taskIds) {
      db.prepare(
        `INSERT INTO tasks (id, contact_type, subject, scheduled_at)
         VALUES (?, 'email', ?, '2026-12-10T12:00:00.000Z')`,
      ).run(id, id);
    }
    db.prepare(
      `INSERT INTO task_entity_links (task_id, entity_type, entity_id)
       VALUES ('integrity-associated', 'company', 'integrity-company-1'),
              ('integrity-no-contact', 'company', 'integrity-company-2'),
              ('integrity-mismatch', 'company', 'integrity-company-2')`,
    ).run();

    try {
      db.prepare(
        `INSERT INTO task_contact_associations (task_id, contact_id)
         VALUES ('integrity-associated', 'integrity-contact-1')`,
      ).run();

      expect(
        db
          .prepare(
            "SELECT COUNT(*) AS total FROM task_contact_associations WHERE task_id = 'integrity-no-contact'",
          )
          .get(),
      ).toEqual({ total: 0 });
      expect(() =>
        db
          .prepare(
            `INSERT INTO task_contact_associations (task_id, contact_id)
             VALUES ('integrity-mismatch', 'integrity-contact-1')`,
          )
          .run(),
      ).toThrow(/must match task company context/i);
      expect(() =>
        db
          .prepare(
            "UPDATE task_contact_associations SET contact_id = 'integrity-contact-2' WHERE task_id = 'integrity-associated'",
          )
          .run(),
      ).toThrow(/must match task company context/i);
      expect(() =>
        db
          .prepare(
            "UPDATE task_entity_links SET entity_id = 'integrity-company-2' WHERE task_id = 'integrity-associated'",
          )
          .run(),
      ).toThrow(/conflicts with associated contact company/i);
      expect(() =>
        db
          .prepare(
            "UPDATE task_entity_links SET entity_type = 'contact', entity_id = 'integrity-contact-1' WHERE task_id = 'integrity-associated'",
          )
          .run(),
      ).toThrow(/conflicts with associated contact company/i);
      expect(() =>
        db
          .prepare(
            "UPDATE contacts SET company_id = 'integrity-company-2' WHERE id = 'integrity-contact-1'",
          )
          .run(),
      ).toThrow(/contact company conflicts with task association/i);
    } finally {
      db.prepare("DELETE FROM tasks WHERE id IN (?, ?, ?)").run(...taskIds);
      db.prepare(
        "DELETE FROM contacts WHERE id IN ('integrity-contact-1', 'integrity-contact-2')",
      ).run();
      db.prepare(
        "DELETE FROM companies WHERE id IN ('integrity-company-1', 'integrity-company-2')",
      ).run();
    }
  });

  it("registra as versões 001 a 016 em schema_migrations no banco novo", () => {
    const rows = getDb()
      .prepare("SELECT version, name FROM schema_migrations ORDER BY version")
      .all();
    expect(rows).toEqual([
      { version: "001", name: "contacts_soft_delete" },
      { version: "002", name: "app_settings" },
      { version: "003", name: "events" },
      { version: "004", name: "leads" },
      { version: "005", name: "contacts_address" },
      { version: "006", name: "clients_lead_fields" },
      { version: "007", name: "rename_clients_to_companies" },
      { version: "008", name: "lead_status_history" },
      { version: "009", name: "task_contexts" },
      { version: "010", name: "task_lifecycle" },
      { version: "011", name: "company_description" },
      { version: "012", name: "lead_contacts_preferences" },
      { version: "013", name: "opportunity_recurring_revenue" },
      { version: "014", name: "opportunity_options" },
      { version: "015", name: "task_status_changed_at" },
      { version: "016", name: "task_responsible" },
    ]);
  });
});
