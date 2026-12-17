import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { Client } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import type { LeadsRepository } from "../contracts";

// Teste real contra PostgreSQL, executado somente quando a variável aponta para
// um banco descartável. Exemplo:
//   CRM_TEST_POSTGRES_URL=postgres://test:test@127.0.0.1:55432/crm_test \
//     npx vitest run src/lib/repositories/postgres/leads.integration.test.ts
const testUrl = process.env.CRM_TEST_POSTGRES_URL;
const schemaFile = path.join(
  process.cwd(),
  "database",
  "postgresql",
  "init.sql",
);

// industries e segments começam vazias (sem seed), então os testes criam uma
// entrada de cada para satisfazer as FKs NOT NULL de `leads`.
const industryId = "industry-tecnologia";
const segmentId = "segment-enterprise";

const leadColumns = [
  "id",
  "company_name",
  "trade_name",
  "tax_id",
  "industry_id",
  "segment_id",
  "revenue_band",
  "employee_band",
  "street",
  "street_number",
  "neighborhood",
  "city_id",
  "state",
  "postal_code",
  "country_id",
  "lead_source_id",
  "contact_first_name",
  "contact_last_name",
  "contact_phone",
  "contact_email",
  "contact_job_title_id",
  "status",
  "disqualification_reason",
  "opportunity_id",
  "converted_at",
  "budget",
  "is_active",
] as const;

describe.runIf(Boolean(testUrl))("leads no PostgreSQL real", () => {
  let client: Client;
  let repo: LeadsRepository;

  beforeAll(async () => {
    process.env.CRM_POSTGRES_URL = testUrl;
    client = new Client({ connectionString: testUrl });
    await client.connect();
    await client.query(fs.readFileSync(schemaFile, "utf8"));
    repo = (await import("./leads")).postgresLeadsRepository;
  });

  beforeEach(async () => {
    // `leads` (RESTRICT em opportunities) precisa sair antes de opportunities;
    // industries/segments ficam por último porque `leads` os referencia.
    await client.query(
      "DELETE FROM tasks; DELETE FROM leads; DELETE FROM events; DELETE FROM opportunities; DELETE FROM contacts; DELETE FROM companies; DELETE FROM industries; DELETE FROM segments;",
    );
    await client.query("INSERT INTO industries (id, name) VALUES ($1, $2)", [
      industryId,
      "Tecnologia",
    ]);
    await client.query("INSERT INTO segments (id, name) VALUES ($1, $2)", [
      segmentId,
      "Enterprise",
    ]);
  });

  afterAll(async () => {
    await client?.end();
    const globalForPostgres = globalThis as unknown as {
      crmPostgresPool?: { end(): Promise<void> };
    };
    await globalForPostgres.crmPostgresPool?.end();
    delete globalForPostgres.crmPostgresPool;
    delete process.env.CRM_POSTGRES_URL;
  });

  function baseLead(
    overrides: Record<string, unknown> = {},
  ): Record<string, unknown> {
    return {
      id: randomUUID(),
      company_name: "Empresa Base Ltda.",
      trade_name: "Base",
      tax_id: "12345678000190",
      industry_id: industryId,
      segment_id: segmentId,
      revenue_band: "Até R$ 10 milhões",
      employee_band: "1-50",
      street: "Rua Teste",
      street_number: "100",
      neighborhood: "Centro",
      city_id: "city-sao-paulo",
      state: "SP",
      postal_code: "01000-000",
      country_id: "country-brasil",
      lead_source_id: "lead-source-site",
      contact_first_name: null,
      contact_last_name: null,
      contact_phone: null,
      contact_email: null,
      contact_job_title_id: null,
      status: "Novo",
      disqualification_reason: null,
      opportunity_id: null,
      converted_at: null,
      budget: null,
      is_active: 1,
      ...overrides,
    };
  }

  async function insertLead(
    overrides: Record<string, unknown> = {},
  ): Promise<Record<string, unknown>> {
    const row = baseLead(overrides);
    await client.query(
      `INSERT INTO leads (${leadColumns.join(", ")})
       VALUES (${leadColumns.map((_, index) => `$${index + 1}`).join(", ")})`,
      leadColumns.map((column) => row[column]),
    );
    return row;
  }

  describe("listLeads", () => {
    it("pagina com filtros e desempate estável sem expor dados de cadastro", async () => {
      const first = await insertLead({ company_name: "Alfa 1", status: "Novo" });
      const second = await insertLead({ company_name: "Alfa 2", status: "Novo" });
      const third = await insertLead({ company_name: "Alfa 3", status: "Novo" });
      await insertLead({ company_name: "Beta", status: "Novo" });
      await insertLead({ company_name: "Alfa inativo", is_active: 0 });
      await client.query("UPDATE leads SET updated_at = $1", ["2026-01-01T00:00:00.000Z"]);
      const expected = [first.id, second.id, third.id].sort().reverse();
      const page1 = await repo.listLeads("alfa", ["Novo"], { limit: 2, offset: 0 });
      const page2 = await repo.listLeads("alfa", ["Novo"], { limit: 2, offset: 2 });
      expect([...page1, ...page2].map((row) => row.id)).toEqual(expected);
      expect(page2).toHaveLength(1);
      expect(page1[0]).toHaveProperty("lead_source");
      for (const field of ["street", "tax_id", "contact_phone", "next_activity_at", "meeting_at"])
        expect(page1[0]).not.toHaveProperty(field);
      expect(await repo.listLeads("alfa", ["Qualificando"], { limit: 2, offset: 0 })).toEqual([]);
    });
    it("resume atividades reais por Lead, ignora tarefas encerradas e não usa Comunicação como fallback", async () => {
      const first = await insertLead();
      const other = await insertLead();
      const empty = await insertLead();
      const task = async (
        leadId: unknown,
        type: string,
        status: string,
        at: string,
      ) => {
        const id = randomUUID();
        await client.query(
          "INSERT INTO tasks (id, contact_type, subject, status, scheduled_at) VALUES ($1, $2, 'Atividade', $3, $4)",
          [id, type, status, at],
        );
        await client.query(
          "INSERT INTO task_entity_links (task_id, entity_type, entity_id) VALUES ($1, 'lead', $2)",
          [id, leadId],
        );
      };
      await task(first.id, "Reunião", "Concluída", "2020-01-01T12:00:00Z");
      await task(first.id, "Reunião", "Cancelada", "2020-01-02T12:00:00Z");
      await task(first.id, "Reunião", "Agendada", "2026-12-12T12:00:00Z");
      await task(first.id, "compromisso", "Agendada", "2026-12-11T12:00:00Z");
      await task(first.id, "Ligar", "Agendada", "2026-01-01T10:00:00-03:00");
      await task(first.id, "WhatsApp", "Agendada", "2026-01-01T12:00:00Z");
      await task(other.id, "Reunião", "Agendada", "2025-01-01T12:00:00Z");
      await client.query(
        "UPDATE leads SET next_interaction_date = '2020-01-01' WHERE id = $1",
        [empty.id],
      );
      const rows = await repo.listLeads(null, null);
      expect(rows.find((row) => row.id === first.id)).toMatchObject({
        next_activity_at: "2026-01-01T12:00:00Z",
        meeting_at: "2026-12-11T12:00:00Z",
      });
      expect(rows.find((row) => row.id === other.id)).toMatchObject({
        next_activity_at: "2025-01-01T12:00:00Z",
        meeting_at: "2025-01-01T12:00:00Z",
      });
      expect(rows.find((row) => row.id === empty.id)).toMatchObject({
        next_activity_at: null,
        meeting_at: null,
      });
    });

    it("retorna lista vazia quando não há leads", async () => {
      expect(await repo.listLeads(null, null)).toEqual([]);
    });

    it("ordena por updated_at em ordem decrescente", async () => {
      const older = await insertLead({ company_name: "Mais Antigo Ltda." });
      const newer = await insertLead({ company_name: "Mais Recente Ltda." });
      await client.query("UPDATE leads SET updated_at = $1 WHERE id = $2", [
        "2026-01-01T00:00:00.000Z",
        older.id,
      ]);
      await client.query("UPDATE leads SET updated_at = $1 WHERE id = $2", [
        "2026-02-01T00:00:00.000Z",
        newer.id,
      ]);

      const rows = await repo.listLeads(null, null);

      expect(rows.map((row) => row.company_name)).toEqual([
        "Mais Recente Ltda.",
        "Mais Antigo Ltda.",
      ]);
    });

    it("busca por razão social e nome do contato ignorando caixa e acento", async () => {
      await insertLead({ company_name: "São Paulo Consultoria Ltda." });
      await insertLead({
        contact_first_name: "José",
        contact_last_name: "Silva",
      });

      expect(await repo.listLeads("sao paulo", null)).toHaveLength(1);
      expect(await repo.listLeads("JOSE", null)).toHaveLength(1);
    });

    it("filtra por um ou vários status", async () => {
      await insertLead({ status: "Novo" });
      await insertLead({ status: "Em contato" });
      await insertLead({ status: "Qualificando" });

      expect(await repo.listLeads(null, ["Em contato"])).toHaveLength(1);
      expect(await repo.listLeads(null, ["Novo", "Qualificando"])).toHaveLength(
        2,
      );
    });

    it("não lista leads desativados (is_active = 0)", async () => {
      await insertLead({ company_name: "Inativo Ltda.", is_active: 0 });
      await insertLead({ company_name: "Ativo Ltda." });

      const rows = await repo.listLeads(null, null);

      expect(rows).toHaveLength(1);
      expect(rows[0].company_name).toBe("Ativo Ltda.");
    });

    it("resolve os nomes das referências via LEFT JOIN", async () => {
      await insertLead({ lead_source_id: "lead-source-linkedin" });

      const rows = await repo.listLeads(null, null);

      expect(rows[0]).toMatchObject({
        lead_source: "LinkedIn",
        industry: "Tecnologia",
        segment: "Enterprise",
        city: "São Paulo",
        country: "Brasil",
      });
    });
  });

  describe("restrições do schema", () => {
    it("rejeita status inválido", async () => {
      await expect(insertLead({ status: "Inválido" })).rejects.toThrow(
        /leads_status_check/,
      );
    });

    it("exige motivo quando o lead está desqualificado", async () => {
      await expect(
        insertLead({
          status: "Desqualificado",
          disqualification_reason: null,
        }),
      ).rejects.toThrow(/lead_disqualification_reason_check/);
    });

    it("exige opportunity_id e converted_at quando o status é Qualificado", async () => {
      await expect(insertLead({ status: "Qualificado" })).rejects.toThrow(
        /lead_conversion_biconditional/,
      );
    });

    it("rejeita budget não canônico ou negativo", async () => {
      await expect(insertLead({ budget: "-100" })).rejects.toThrow(
        /lead_budget_nonnegative/,
      );
      await expect(insertLead({ budget: "1,5" })).rejects.toThrow(
        /lead_budget_nonnegative/,
      );
    });

    it("rejeita cargo inexistente em job_titles", async () => {
      await expect(
        insertLead({ contact_job_title_id: "job-title-inexistente" }),
      ).rejects.toThrow(/leads_contact_job_title_id_fkey/);
    });
  });

  describe("referências", () => {
    it("devolve as seis listas com os seeds", async () => {
      const references = await repo.listLeadReferences();

      expect(Object.keys(references).sort()).toEqual([
        "cities",
        "countries",
        "industries",
        "job_titles",
        "lead_sources",
        "segments",
      ]);
      expect(references.lead_sources).toContainEqual({
        id: "lead-source-site",
        name: "Site",
      });
      expect(references.cities).toContainEqual({
        id: "city-sao-paulo",
        name: "São Paulo",
      });
    });

    it("cria uma opção e recusa duplicata", async () => {
      const created = await repo.createLeadReference("industries", "Saúde");

      expect(created).toMatchObject({ name: "Saúde" });
      expect(await repo.createLeadReference("industries", "Saúde")).toBeNull();
    });
  });

  describe("createLead", () => {
    it("cria o lead em Novo e devolve o id", async () => {
      const created = await repo.createLead({
        company_name: "Empresa Alfa Ltda.",
        trade_name: "Alfa",
        tax_id: "11222333000181",
        industry_id: industryId,
        segment_id: segmentId,
        revenue_band: "Até R$ 10 milhões",
        employee_band: "1-50",
        street: "Rua Teste",
        street_number: "100",
        neighborhood: "Centro",
        city_id: "city-sao-paulo",
        state: "SP",
        postal_code: "01000-000",
        country_id: "country-brasil",
        lead_source_id: "lead-source-site",
      });

      expect(created?.id).toBeTruthy();

      const rows = await repo.listLeads(null, null);
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({
        company_name: "Empresa Alfa Ltda.",
        status: "Novo",
        lead_source: "Site",
      });
    });

    it("propaga violação de FK para referência inexistente", async () => {
      await expect(
        repo.createLead({
          company_name: "Empresa Alfa Ltda.",
          trade_name: "Alfa",
          tax_id: "11222333000181",
          industry_id: "industry-inexistente",
          segment_id: segmentId,
          revenue_band: "Até R$ 10 milhões",
          employee_band: "1-50",
          street: "Rua Teste",
          street_number: "100",
          neighborhood: "Centro",
          city_id: "city-sao-paulo",
          state: "SP",
          postal_code: "01000-000",
          country_id: "country-brasil",
          lead_source_id: "lead-source-site",
        }),
      ).rejects.toThrow(/foreign key/i);
    });
  });

  describe("edição", () => {
    const fullLead = (overrides: Record<string, unknown> = {}) => ({
      company_name: "Empresa Alfa Ltda.",
      trade_name: "Alfa",
      tax_id: "11222333000181",
      industry_id: industryId,
      segment_id: segmentId,
      revenue_band: "Até R$ 10 milhões",
      employee_band: "1-50",
      street: "Rua Teste",
      street_number: "100",
      neighborhood: "Centro",
      city_id: "city-sao-paulo",
      state: "SP",
      postal_code: "01000-000",
      country_id: "country-brasil",
      lead_source_id: "lead-source-site",
      ...overrides,
    });

    it("busca o lead e atualiza campos com o status", async () => {
      const created = await repo.createLead(fullLead());

      const found = await repo.getLead(created!.id);
      expect(found?.company_name).toBe("Empresa Alfa Ltda.");
      expect(found?.status).toBe("Novo");

      const updated = await repo.updateLead(created!.id, {
        ...fullLead({ company_name: "Empresa Editada Ltda." }),
        status: "Em contato",
      });

      expect(updated?.company_name).toBe("Empresa Editada Ltda.");
      expect(updated?.status).toBe("Em contato");
      expect(updated?.disqualification_reason).toBeNull();
    });

    it("grava motivo ao desqualificar", async () => {
      const created = await repo.createLead(fullLead());

      const updated = await repo.updateLead(created!.id, {
        ...fullLead(),
        status: "Desqualificado",
        disqualification_reason: "Prazo",
      });

      expect(updated?.status).toBe("Desqualificado");
      expect(updated?.disqualification_reason).toBe("Prazo");
      await expect(
        repo.listLeadStatusHistory(created!.id),
      ).resolves.toMatchObject([
        { to_status: "Novo", disqualification_reason_snapshot: null },
        {
          from_status: "Novo",
          to_status: "Desqualificado",
          disqualification_reason_snapshot: "Prazo",
        },
      ]);
    });

    it("aplica constraints de snapshot em transições e conversões", async () => {
      const created = await repo.createLead(fullLead());
      const insertHistory = (
        fromStatus: string,
        toStatus: string,
        eventOrder: number,
        snapshot: string | null,
      ) =>
        client.query(
          `INSERT INTO lead_status_history
             (id, lead_id, from_status, to_status, changed_at, event_order,
              disqualification_reason_snapshot)
           VALUES ($1, $2, $3, $4, $5, $6, $7)`,
          [
            randomUUID(),
            created!.id,
            fromStatus,
            toStatus,
            new Date().toISOString(),
            eventOrder,
            snapshot,
          ],
        );

      await expect(
        insertHistory("Novo", "Desqualificado", 2, null),
      ).rejects.toMatchObject({ code: "23514" });
      await expect(
        insertHistory("Novo", "Em contato", 2, "Prazo"),
      ).rejects.toMatchObject({ code: "23514" });
      await expect(
        insertHistory("Desqualificado", "Qualificado", 2, null),
      ).rejects.toMatchObject({ code: "23514" });

      await expect(
        insertHistory("Novo", "Desqualificado", 2, "Prazo"),
      ).resolves.toMatchObject({ rowCount: 1 });
      await expect(
        insertHistory("Desqualificado", "Qualificado", 3, "Prazo"),
      ).resolves.toMatchObject({ rowCount: 1 });
    });

    it("devolve null para lead inexistente", async () => {
      expect(await repo.getLead("lead-inexistente")).toBeNull();
      expect(
        await repo.updateLead("lead-inexistente", {
          ...fullLead(),
          status: "Novo",
        }),
      ).toBeNull();
    });
  });

  describe("conversão", () => {
    const convertibleLead = (overrides: Record<string, unknown> = {}) => ({
      company_name: "Empresa Conversão Ltda.",
      trade_name: "Conversão",
      tax_id: "11222333000181",
      industry_id: industryId,
      segment_id: segmentId,
      revenue_band: "Até R$ 10 milhões",
      employee_band: "1-50",
      street: "Rua da Empresa",
      street_number: "10",
      complement: null,
      neighborhood: "Centro",
      city_id: "city-sao-paulo",
      state: "SP",
      postal_code: "01000-000",
      country_id: "country-brasil",
      lead_source_id: "lead-source-site",
      contact_first_name: "Marina",
      contact_last_name: "Costa",
      contact_email: "marina@example.com",
      contact_same_address: 1,
      desired_solution: "Migração de ERP",
      identified_pain: "Sistemas legados",
      budget: "250000.00",
      ...overrides,
    });

    async function leadIn(status: string) {
      const created = await repo.createLead(convertibleLead());
      await repo.updateLead(created!.id, {
        ...convertibleLead(),
        status,
      });
      return created!.id;
    }

    it("cria empresa, contato e oportunidade e promove o lead", async () => {
      const id = await leadIn("Em contato");

      const result = await repo.convertLead(id, {
        name: "Oportunidade ERP",
        value: "120000.00",
        project_hours: "80.00",
      });

      expect(result).toBeTruthy();
      const lead = await repo.getLead(id);
      expect(lead?.status).toBe("Qualificado");
      expect(lead?.opportunity_id).toBe(result!.opportunity_id);

      const clientRow = await client.query(
        "SELECT company_name, industry, city FROM companies WHERE id = $1",
        [result!.company_id],
      );
      expect(clientRow.rows[0]).toMatchObject({
        company_name: "Empresa Conversão Ltda.",
        industry: "Tecnologia",
        city: "São Paulo",
      });

      const contactRow = await client.query(
        "SELECT full_name, email, street, is_primary FROM contacts WHERE id = $1",
        [result!.contact_id],
      );
      expect(contactRow.rows[0]).toMatchObject({
        full_name: "Marina Costa",
        email: "marina@example.com",
        street: "Rua da Empresa",
        is_primary: 1,
      });

      const opportunityRow = await client.query(
        "SELECT name, value, project_hours, customer_need, offered_solution, budget FROM opportunities WHERE id = $1",
        [result!.opportunity_id],
      );
      expect(opportunityRow.rows[0]).toMatchObject({
        name: "Oportunidade ERP",
        value: "120000.00",
        project_hours: "80.00",
        customer_need: null,
        offered_solution: null,
        budget: null,
      });
    });

    it.each([
      ["lead-source-site", null, "Site"],
      ["lead-source-outro", "indicação local", "Outro — indicação local"],
      ["lead-source-outro", null, "Outro"],
    ])(
      "preserva origem %s com detalhe %s em empresa",
      async (sourceId, detail, expected) => {
        const body = convertibleLead({
          lead_source_id: sourceId,
          ...(sourceId === "lead-source-outro"
            ? { lead_source_other: detail ?? "detalhe removido" }
            : {}),
        });
        const created = await repo.createLead(body);
        if (sourceId === "lead-source-outro" && !detail) {
          // Registro legado sem detalhe, não permitido para novas entradas.
          await client.query(
            "UPDATE leads SET lead_source_other = NULL WHERE id = $1",
            [created!.id],
          );
        }
        const result = await repo.convertLead(created!.id, { name: "Projeto" });
        const company = await client.query(
          "SELECT lead_source, notes FROM companies WHERE id = $1",
          [result!.company_id],
        );
        expect(company.rows[0]).toEqual({ lead_source: expected, notes: null });
        expect((await repo.getLead(created!.id))?.lead_source_other).toBe(
          detail,
        );
      },
    );

    it("converte um lead Novo e registra o histórico sem resíduo", async () => {
      const id = await leadIn("Novo");

      const conversion = await repo.convertLead(id, {
        name: "Oportunidade",
      });

      expect(conversion).toBeTruthy();
      expect((await repo.getLead(id))?.status).toBe("Qualificado");
      const history = await repo.listLeadStatusHistory(id);
      expect(
        history?.map((event) => [event.from_status, event.to_status]),
      ).toEqual([
        [null, "Novo"],
        ["Novo", "Qualificado"],
      ]);
    });
  });
});
