import { describe, expect, it, vi } from "vitest";

const { redirect } = vi.hoisted(() => ({ redirect: vi.fn() }));
vi.mock("next/navigation", () => ({ redirect }));

import EditClientRedirectPage from "./page";

describe("Redirecionamento de /clientes/[id]/editar", () => {
  it("aguarda os params e redireciona para /empresas/[id]/editar", async () => {
    await EditClientRedirectPage({
      params: Promise.resolve({ id: "client-1" }),
    });

    expect(redirect).toHaveBeenCalledWith("/empresas/client-1/editar");
  });
});
