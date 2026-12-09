import { describe, expect, it, vi } from "vitest";

const { redirect } = vi.hoisted(() => ({ redirect: vi.fn() }));
vi.mock("next/navigation", () => ({ redirect }));

import ClientRedirectPage from "./page";

describe("Redirecionamento de /clientes/[id]", () => {
  it("aguarda os params e redireciona para /empresas/[id]", async () => {
    await ClientRedirectPage({ params: Promise.resolve({ id: "client-1" }) });

    expect(redirect).toHaveBeenCalledWith("/empresas/client-1");
  });
});
