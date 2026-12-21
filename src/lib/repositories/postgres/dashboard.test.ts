import { beforeEach, describe, expect, it, vi } from "vitest";

const { query } = vi.hoisted(() => ({ query: vi.fn() }));
vi.mock("./connection", () => ({
  getPostgresPool: () => ({ query }),
}));

import { getMetrics } from "./dashboard";

describe("métricas do painel PostgreSQL (mock, sem banco)", () => {
  beforeEach(() => {
    query.mockReset();
    query.mockResolvedValueOnce({
      rows: [{
        contacts_count: 1,
        opportunities_count: 6,
        open_opportunities_count: 5,
        won_count: 1,
        lost_count: 0,
      }],
    });
  });

  it("transfere valores decimais textuais somente de oportunidades abertas", async () => {
    query.mockResolvedValueOnce({
      rows: [
        { currency: "BRL", value: "0.005" },
        { currency: "BRL", value: "0.005" },
        { currency: "USD", value: "0.20" },
        { currency: "EUR", value: "1" },
        { currency: "PES", value: "10.009" },
      ],
    });
    await expect(getMetrics()).resolves.toMatchObject({
      conversionRate: 100,
      openValueByCurrency: { BRL: "0.02", USD: "0.20", EUR: "1.00", PES: "10.01" },
    });
    expect(query).toHaveBeenCalledTimes(2);
    expect(query.mock.calls[1][0]).toContain("SELECT currency, value");
    expect(query.mock.calls[1][0]).toContain("status NOT IN ('Ganha', 'Perdida')");
  });

  it("rejeita falha da consulta de valores sem emitir total parcial", async () => {
    query.mockRejectedValueOnce(new Error("falha sintética"));
    await expect(getMetrics()).rejects.toThrow("falha sintética");
  });

  it("rejeita ausência de métricas sem consultar valores", async () => {
    query.mockReset();
    query.mockResolvedValueOnce({ rows: [] });
    await expect(getMetrics()).rejects.toThrow("A consulta do painel não retornou métricas.");
    expect(query).toHaveBeenCalledTimes(1);
  });
});
