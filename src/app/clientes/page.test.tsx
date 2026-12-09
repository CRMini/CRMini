import { describe, expect, it, vi } from "vitest";

const { redirect } = vi.hoisted(() => ({ redirect: vi.fn() }));
vi.mock("next/navigation", () => ({ redirect }));

import ClientsRedirectPage from "./page";

describe("Redirecionamento de /clientes", () => {
  it("redireciona para /empresas", () => {
    ClientsRedirectPage();

    expect(redirect).toHaveBeenCalledWith("/empresas");
  });
});
