import { beforeEach, describe, expect, it, vi } from "vitest";

const { query } = vi.hoisted(() => ({ query: vi.fn() }));
vi.mock("./connection", () => ({
  getPostgresPool: () => ({ query }),
}));

import { createOpportunityOption, listOpportunityOptions, listOpportunitySummaries } from "./opportunities";

beforeEach(() => query.mockReset());

describe("listOpportunitySummaries (PostgreSQL, sem banco real)", () => {
  it.each([
    ["asc", "ASC"],
    ["desc", "DESC"],
  ] as const)("consulta projeção ordenada %s com filtros e intervalo parametrizados", async (sort, direction) => {
    query.mockResolvedValue({ rows: [{ id: "opp-1", name: "Projeto" }] });
    expect(await listOpportunitySummaries("São Paulo", "company-1", "Proposta", {
      limit: 51, offset: 50, sort,
    })).toEqual([{ id: "opp-1", name: "Projeto" }]);
    const [sql, values] = query.mock.calls[0];
    expect(sql).not.toContain("o.*");
    expect(sql).toContain("p.company_id = o.company_id");
    expect(sql).toContain(`o.expected_close_at ${direction}`);
    expect(sql).toContain("o.created_at DESC, o.id DESC");
    expect(sql).toContain("LIMIT $4 OFFSET $5");
    expect(values).toEqual(["São Paulo", "company-1", "Proposta", 51, 50]);
  });
});

describe("catálogo de oportunidades (PostgreSQL, sem banco real)", () => {
  it("retorna opções do catálogo e dos registros legados por tipo", async () => {
    query.mockResolvedValueOnce({ rows: [{ name: "Tecnologia A" }] })
      .mockResolvedValueOnce({ rows: [{ name: "Serviço A" }] });
    expect(await listOpportunityOptions()).toEqual({
      technology: ["Tecnologia A"],
      service_type: ["Serviço A"],
    });
    expect(query.mock.calls[0][0]).toContain("UNION SELECT technology");
    expect(query.mock.calls[0][1]).toEqual(["technology"]);
    expect(query.mock.calls[1][0]).toContain("UNION SELECT service_type");
  });

  it("insere valores parametrizados e sinaliza duplicata", async () => {
    query.mockResolvedValueOnce({ rows: [{ name: "Tecnologia A" }] })
      .mockResolvedValueOnce({ rows: [] });
    expect(await createOpportunityOption("technology", "Tecnologia A")).toBe("Tecnologia A");
    expect(query.mock.calls[0][0]).toContain("ON CONFLICT (type, name) DO NOTHING");
    expect(query.mock.calls[0][1].slice(1)).toEqual(["technology", "Tecnologia A"]);
    expect(await createOpportunityOption("technology", "Tecnologia A")).toBeNull();
  });
});
