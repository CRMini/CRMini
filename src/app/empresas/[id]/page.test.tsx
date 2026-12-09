import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const { CompanyDetail } = vi.hoisted(() => ({
  CompanyDetail: vi.fn(() => <div data-testid="company-detail" />),
}));

vi.mock("@/components/company-detail", () => ({ default: CompanyDetail }));

import CompanyDetailPage from "./page";

afterEach(() => cleanup());

describe("Página de detalhes da empresa", () => {
  it("aguarda os params e repassa o id aos detalhes", async () => {
    render(
      await CompanyDetailPage({ params: Promise.resolve({ id: "company-1" }) }),
    );

    expect(CompanyDetail).toHaveBeenCalledTimes(1);
    expect(CompanyDetail.mock.calls[0][0]).toEqual({ id: "company-1" });
    expect(screen.getByTestId("company-detail")).toBeInTheDocument();
  });
});
