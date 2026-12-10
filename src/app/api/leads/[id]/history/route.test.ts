import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const { listLeadStatusHistory } = vi.hoisted(() => ({
  listLeadStatusHistory: vi.fn(),
}));

vi.mock("@/lib/repositories/leads", () => ({ listLeadStatusHistory }));

import { GET } from "./route";

const params = { params: Promise.resolve({ id: "lead-1" }) };

describe("GET /api/leads/[id]/history", () => {
  beforeEach(() => {
    listLeadStatusHistory.mockReset();
  });

  it("devolve o histórico ordenado pelo repositório", async () => {
    const history = [
      {
        id: "event-1",
        lead_id: "lead-1",
        from_status: null,
        to_status: "Novo",
        changed_at: "2026-01-01T00:00:00.000Z",
        event_order: 1,
        disqualification_reason_snapshot: null,
      },
    ];
    listLeadStatusHistory.mockResolvedValue(history);

    const response = await GET(
      new NextRequest("http://localhost/api/leads/lead-1/history"),
      params,
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual(history);
    expect(listLeadStatusHistory).toHaveBeenCalledWith("lead-1");
  });

  it("retorna 404 quando o lead não existe", async () => {
    listLeadStatusHistory.mockResolvedValue(null);

    const response = await GET(
      new NextRequest("http://localhost/api/leads/lead-1/history"),
      params,
    );

    expect(response.status).toBe(404);
    await expect(response.json()).resolves.toEqual({
      error: "Lead não encontrado.",
    });
  });

  it("retorna 500 quando a consulta falha", async () => {
    listLeadStatusHistory.mockRejectedValue(new Error("db failure"));

    const response = await GET(
      new NextRequest("http://localhost/api/leads/lead-1/history"),
      params,
    );

    expect(response.status).toBe(500);
    await expect(response.json()).resolves.toEqual({
      error: "Não foi possível carregar o histórico do lead.",
    });
  });
});
