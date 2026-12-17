import { beforeEach, describe, expect, it, vi } from "vitest";

const { poolQuery, txQuery } = vi.hoisted(() => ({
  poolQuery: vi.fn(),
  txQuery: vi.fn(),
}));

vi.mock("./connection", () => ({
  getPostgresPool: () => ({ query: poolQuery }),
  withPostgresTransaction: (
    callback: (client: { query: typeof txQuery }) => Promise<unknown>,
  ) => callback({ query: txQuery }),
}));

import {
  createLead,
  listLeadStatusHistory,
  listLeads,
  updateLead,
} from "./leads";
import { LeadStatusTransitionConflictError } from "../errors";

const validLead = {
  company_name: "Empresa Alfa Ltda.",
  trade_name: "Alfa",
  tax_id: "11222333000181",
  industry_id: "industry-tech",
  segment_id: "segment-enterprise",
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
};

beforeEach(() => {
  poolQuery.mockReset();
  txQuery.mockReset();
});

describe("leads (PostgreSQL) sem banco real", () => {
  it("pagina com parâmetros vinculados e mantém a consulta legada sem limite", async () => {
    poolQuery.mockResolvedValue({ rows: [{ id: "lead-1" }] });
    await expect(listLeads("Alfa", ["Novo"], { limit: 26, offset: 25 })).resolves.toEqual([{ id: "lead-1" }]);
    expect(poolQuery).toHaveBeenCalledWith(
      expect.stringMatching(/ORDER BY l\.updated_at DESC, l\.id DESC\s+LIMIT \$3 OFFSET \$4/),
      ["Alfa", ["Novo"], 26, 25],
    );
    expect(poolQuery.mock.calls[0][0]).not.toContain("task_entity_links");
    expect(poolQuery.mock.calls[0][0]).not.toContain("l.tax_id,");
    await listLeads(null, null);
    expect(poolQuery.mock.calls[1][0]).not.toContain("LIMIT $3");
    expect(poolQuery.mock.calls[1][1]).toEqual([null, null]);
  });
  it("cria o lead e seu evento baseline na mesma transação", async () => {
    txQuery
      .mockResolvedValueOnce({
        rows: [{ id: "lead-1", created_at: "2026-03-10T12:00:00.000Z" }],
      })
      .mockResolvedValueOnce({ rows: [] });

    await expect(createLead(validLead)).resolves.toEqual({ id: "lead-1" });

    expect(txQuery).toHaveBeenCalledTimes(2);
    expect(txQuery.mock.calls[0][0]).toContain("INSERT INTO leads");
    expect(txQuery.mock.calls[1][0]).toContain("INSERT INTO lead_status_history");
    expect(txQuery.mock.calls[1][1]).toEqual([
      expect.any(String),
      "lead-1",
      "2026-03-10T12:00:00.000Z",
    ]);
  });

  it("grava transição permitida e evento histórico juntos", async () => {
    txQuery
      .mockResolvedValueOnce({
        rows: [{ id: "lead-1", status: "Novo", disqualification_reason: null }],
      })
      .mockResolvedValueOnce({
        rows: [{ id: "lead-1", status: "Em contato" }],
      })
      .mockResolvedValueOnce({ rows: [] });

    const updated = await updateLead("lead-1", { status: "Em contato" });

    expect(updated).toMatchObject({ id: "lead-1", status: "Em contato" });
    expect(txQuery.mock.calls[0][0]).toContain("FOR UPDATE");
    expect(txQuery.mock.calls[1][0]).toContain("UPDATE leads");
    expect(txQuery.mock.calls[2][0]).toContain("INSERT INTO lead_status_history");
    expect(txQuery.mock.calls[2][1]).toEqual([
      expect.any(String),
      "lead-1",
      "Novo",
      "Em contato",
      expect.any(String),
      null,
    ]);
  });

  it("registra o motivo como snapshot ao desqualificar", async () => {
    txQuery
      .mockResolvedValueOnce({
        rows: [{ id: "lead-1", status: "Novo", disqualification_reason: null }],
      })
      .mockResolvedValueOnce({
        rows: [{ id: "lead-1", status: "Desqualificado" }],
      })
      .mockResolvedValueOnce({ rows: [] });

    await updateLead("lead-1", {
      status: "Desqualificado",
      disqualification_reason: "Prazo",
    });

    expect(txQuery.mock.calls[2][1]).toEqual([
      expect.any(String),
      "lead-1",
      "Novo",
      "Desqualificado",
      expect.any(String),
      "Prazo",
    ]);
  });

  it("lança conflito para transição inválida sem executar UPDATE", async () => {
    txQuery.mockResolvedValueOnce({
      rows: [{ id: "lead-1", status: "Novo", disqualification_reason: null }],
    });

    await expect(updateLead("lead-1", { status: "Qualificado" })).rejects.toBeInstanceOf(
      LeadStatusTransitionConflictError,
    );

    expect(txQuery).toHaveBeenCalledTimes(1);
    expect(txQuery.mock.calls[0][0]).toContain("FOR UPDATE");
  });

  it("preserva o lead e não cria evento quando a edição não muda o status", async () => {
    txQuery
      .mockResolvedValueOnce({
        rows: [{ id: "lead-1", status: "Novo", disqualification_reason: null }],
      })
      .mockResolvedValueOnce({
        rows: [{ id: "lead-1", status: "Novo", company_name: "Nome alterado" }],
      });

    await updateLead("lead-1", { company_name: "Nome alterado" });

    expect(txQuery).toHaveBeenCalledTimes(2);
    expect(txQuery.mock.calls[1][0]).toContain("UPDATE leads");
  });

  it("lista o histórico por sequência de eventos e devolve null para lead ausente", async () => {
    const history = [
      {
        id: "event-1",
        lead_id: "lead-1",
        from_status: null,
        to_status: "Novo",
        changed_at: "2026-03-10T12:00:00.000Z",
        event_order: 1,
        disqualification_reason_snapshot: null,
      },
    ];
    poolQuery
      .mockResolvedValueOnce({ rows: [{ "?column?": 1 }] })
      .mockResolvedValueOnce({ rows: history });

    await expect(listLeadStatusHistory("lead-1")).resolves.toEqual(history);
    expect(poolQuery.mock.calls[1][0]).toContain("ORDER BY event_order ASC");
    expect(poolQuery.mock.calls[1][1]).toEqual(["lead-1"]);

    poolQuery.mockReset();
    poolQuery.mockResolvedValueOnce({ rows: [] });
    await expect(listLeadStatusHistory("missing")).resolves.toBeNull();
    expect(poolQuery).toHaveBeenCalledTimes(1);
  });

  it("ordena leads por updated_at decrescente e repassa filtros", async () => {
    poolQuery.mockResolvedValue({ rows: [{ id: "lead-1" }] });

    await expect(listLeads("alfa", ["Novo", "Em contato"])).resolves.toEqual([
      { id: "lead-1" },
    ]);

    expect(poolQuery.mock.calls[0][0]).toContain("ORDER BY l.updated_at DESC");
    expect(poolQuery.mock.calls[0][1]).toEqual([
      "alfa",
      ["Novo", "Em contato"],
    ]);
  });
});
