import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const { CompanyForm } = vi.hoisted(() => ({
  CompanyForm: vi.fn(() => <div data-testid="company-form" />),
}));

vi.mock("@/components/company-form", () => ({ default: CompanyForm }));

import EditCompanyPage from "./page";

afterEach(() => cleanup());

describe("Página de edição da empresa", () => {
  it("aguarda os params e repassa o id ao formulário", async () => {
    render(
      await EditCompanyPage({ params: Promise.resolve({ id: "company-1" }) }),
    );

    expect(CompanyForm).toHaveBeenCalledTimes(1);
    expect(CompanyForm.mock.calls[0][0]).toEqual({ id: "company-1" });
    expect(screen.getByTestId("company-form")).toBeInTheDocument();
  });
});
