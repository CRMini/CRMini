import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const { CompanyForm } = vi.hoisted(() => ({
  CompanyForm: vi.fn(() => <div data-testid="company-form" />),
}));

vi.mock("@/components/company-form", () => ({ default: CompanyForm }));

import NewCompanyPage from "./page";

afterEach(() => cleanup());

describe("Página de nova empresa", () => {
  it("renderiza o formulário sem id", () => {
    render(<NewCompanyPage />);

    expect(CompanyForm).toHaveBeenCalledTimes(1);
    expect(CompanyForm.mock.calls[0][0]).toEqual({});
    expect(screen.getByTestId("company-form")).toBeInTheDocument();
  });
});
