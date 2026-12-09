import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const { CompaniesView } = vi.hoisted(() => ({
  CompaniesView: vi.fn(() => <div data-testid="companies-view" />),
}));

vi.mock("@/components/companies-view", () => ({ default: CompaniesView }));

import CompaniesPage from "./page";

afterEach(() => cleanup());

describe("Página de empresas", () => {
  it("renderiza a lista de empresas", () => {
    render(<CompaniesPage />);

    expect(CompaniesView).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId("companies-view")).toBeInTheDocument();
  });
});
