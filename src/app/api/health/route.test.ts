import { afterEach, expect, it, vi } from "vitest";

const { getUserName } = vi.hoisted(() => ({ getUserName: vi.fn() }));
vi.mock("@/lib/repositories/settings", () => ({ getUserName }));

import { GET } from "./route";

const originalDriver = process.env.CRM_DB_DRIVER;

afterEach(() => {
  if (originalDriver === undefined) delete process.env.CRM_DB_DRIVER;
  else process.env.CRM_DB_DRIVER = originalDriver;
  getUserName.mockReset();
});

it("responde 200 somente após consultar o banco, sem expor dados", async () => {
  process.env.CRM_DB_DRIVER = "postgres";
  getUserName.mockResolvedValue("Nome privado");

  const response = await GET();

  expect(response.status).toBe(200);
  await expect(response.json()).resolves.toEqual({ status: "ok" });
  expect(getUserName).toHaveBeenCalledOnce();
});

it("responde 503 se o banco não estiver disponível", async () => {
  process.env.CRM_DB_DRIVER = "postgres";
  getUserName.mockRejectedValue(new Error("credencial privada"));

  const response = await GET();

  expect(response.status).toBe(503);
  await expect(response.json()).resolves.toEqual({ status: "unavailable" });
});

it("não abre SQLite nem sinaliza readiness fora do modo web", async () => {
  process.env.CRM_DB_DRIVER = "sqlite";

  const response = await GET();

  expect(response.status).toBe(503);
  expect(getUserName).not.toHaveBeenCalled();
});
