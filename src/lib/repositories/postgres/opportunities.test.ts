import { beforeEach, describe, expect, it, vi } from "vitest";

const { query } = vi.hoisted(() => ({ query: vi.fn() }));
vi.mock("./connection", () => ({
  getPostgresPool: () => ({ query }),
}));

import { createOpportunityOption, listOpportunityOptions } from "./opportunities";

beforeEach(() => query.mockReset());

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
