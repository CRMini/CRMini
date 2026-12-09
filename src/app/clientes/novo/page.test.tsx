import { describe, expect, it, vi } from "vitest";

const { redirect } = vi.hoisted(() => ({ redirect: vi.fn() }));
vi.mock("next/navigation", () => ({ redirect }));

import NewClientRedirectPage from "./page";

describe("Redirecionamento de /clientes/novo", () => {
  it("redireciona para /empresas/novo", () => {
    NewClientRedirectPage();

    expect(redirect).toHaveBeenCalledWith("/empresas/novo");
  });
});
