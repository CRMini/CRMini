import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const { listOpportunityOptions, createOpportunityOption } = vi.hoisted(() => ({
  listOpportunityOptions: vi.fn(),
  createOpportunityOption: vi.fn(),
}));
vi.mock("@/lib/repositories/opportunities", () => ({
  listOpportunityOptions,
  createOpportunityOption,
}));

import { GET, POST } from "./route";

function request(body: unknown) {
  return new NextRequest("http://localhost/api/opportunities/options", {
    method: "POST",
    body: JSON.stringify(body),
  });
}

beforeEach(() => {
  listOpportunityOptions.mockReset();
  createOpportunityOption.mockReset();
});

describe("/api/opportunities/options", () => {
  it("lista as opções e retorna 503 quando a consulta falha", async () => {
    const options = { technology: ["Tecnologia A"], service_type: [] };
    listOpportunityOptions.mockResolvedValueOnce(options).mockRejectedValueOnce(new Error("indisponível"));
    const success = await GET();
    expect(success.status).toBe(200);
    await expect(success.json()).resolves.toEqual(options);
    const failure = await GET();
    expect(failure.status).toBe(503);
    await expect(failure.json()).resolves.toEqual({ error: "Não foi possível carregar as opções." });
  });

  it("valida o tipo, nome e corpo antes de chamar o repositório", async () => {
    for (const body of [{ type: "unknown", name: "Nome" }, { type: "technology", name: " " }, { type: "technology", name: "x".repeat(81) }, []]) {
      expect((await POST(request(body))).status).toBe(400);
    }
    const malformed = await POST(new NextRequest("http://localhost/api/opportunities/options", { method: "POST", body: "{" }));
    expect(malformed.status).toBe(400);
    expect(createOpportunityOption).not.toHaveBeenCalled();
  });

  it("cria nome normalizado, identifica duplicata e não expõe falha interna", async () => {
    createOpportunityOption.mockResolvedValueOnce("Serviço A").mockResolvedValueOnce(null).mockRejectedValueOnce(new Error("segredo"));
    const success = await POST(request({ type: "service_type", name: " Serviço A " }));
    expect(success.status).toBe(201);
    await expect(success.json()).resolves.toEqual({ name: "Serviço A" });
    expect(createOpportunityOption).toHaveBeenCalledWith("service_type", "Serviço A");
    const duplicate = await POST(request({ type: "service_type", name: "Serviço A" }));
    expect(duplicate.status).toBe(409);
    await expect(duplicate.json()).resolves.toEqual({ error: "Essa opção já existe." });
    const failure = await POST(request({ type: "service_type", name: "Serviço B" }));
    expect(failure.status).toBe(500);
    await expect(failure.json()).resolves.toEqual({ error: "Não foi possível salvar a opção." });
  });
});
