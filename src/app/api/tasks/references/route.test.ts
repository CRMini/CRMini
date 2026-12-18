import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const { listTaskContextOptions } = vi.hoisted(() => ({ listTaskContextOptions: vi.fn() }));
vi.mock("@/lib/repositories/tasks", () => ({ listTaskContextOptions }));

import { GET } from "./route";

describe("GET /api/tasks/references", () => {
  beforeEach(() => {
    listTaskContextOptions.mockReset();
    listTaskContextOptions.mockResolvedValue([]);
  });

  it("retorna opções compactas sem carregar tarefas ou entidades", async () => {
    const options = [{ type: "company", id: "c1", label: "Empresa Fictícia" }];
    listTaskContextOptions.mockResolvedValue(options);
    const response = await GET(new NextRequest("http://localhost/api/tasks/references"));
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual(options);
    expect(listTaskContextOptions).toHaveBeenCalledExactlyOnceWith(null, null);
  });

  it("filtra opções pelo dia civil", async () => {
    const response = await GET(new NextRequest("http://localhost/api/tasks/references?date=2026-10-12"));
    expect(response.status).toBe(200);
    expect(listTaskContextOptions).toHaveBeenCalledWith("2026-10-12T03:00:00.000Z", "2026-10-13T03:00:00.000Z");
  });

  it.each(["2026-02-30", "invalid", "2026-10-12&date=2026-10-13"])(
    "rejeita data inválida %s", async (date) => {
      const response = await GET(new NextRequest(`http://localhost/api/tasks/references?date=${date}`));
      expect(response.status).toBe(400);
      expect(listTaskContextOptions).not.toHaveBeenCalled();
    },
  );

  it("não revela erros internos na resposta", async () => {
    listTaskContextOptions.mockRejectedValue(new Error("private sql detail"));
    const response = await GET(new NextRequest("http://localhost/api/tasks/references"));
    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({ error: "Não foi possível carregar os vínculos das tarefas." });
  });
});
