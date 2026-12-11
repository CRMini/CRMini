import { describe, expect, it } from "vitest";
import {
  compareLeadAgenda,
  leadAgendaTime,
  type LeadAgenda,
} from "./lead-agenda";

const lead = (id: string, overrides: Partial<LeadAgenda> = {}): LeadAgenda => ({
  id,
  company_name: "Empresa",
  trade_name: null,
  ...overrides,
});

describe("agenda do Kanban de Leads", () => {
  it("usa o menor instante entre reunião e atividade, incluindo atrasadas", () => {
    expect(
      leadAgendaTime(
        lead("a", {
          meeting_at: "2026-12-10T12:00:00Z",
          next_activity_at: "2026-12-09T12:00:00Z",
        }),
      ),
    ).toBe(Date.parse("2026-12-09T12:00:00Z"));
    expect(
      leadAgendaTime(
        lead("b", {
          meeting_at: "2026-12-08T12:00:00Z",
          next_activity_at: "2026-12-09T12:00:00Z",
        }),
      ),
    ).toBe(Date.parse("2026-12-08T12:00:00Z"));
  });

  it("não inventa data quando ausente ou inválida", () => {
    expect(leadAgendaTime(lead("a"))).toBe(Infinity);
    expect(
      leadAgendaTime(
        lead("a", { meeting_at: "inválida", next_activity_at: "" }),
      ),
    ).toBe(Infinity);
  });

  it("ordena por instante real (não texto), sem datas ao final", () => {
    const cards = [
      lead("none"),
      lead("later", { next_activity_at: "2026-12-11T10:00:00-03:00" }),
      lead("earlier", { meeting_at: "2026-12-11T12:00:00Z" }),
    ];
    expect(cards.sort(compareLeadAgenda).map(({ id }) => id)).toEqual([
      "earlier",
      "later",
      "none",
    ]);
  });

  it("desempata por nome fantasia, razão social como fallback e ID", () => {
    const cards = [
      lead("b", { trade_name: "Zeta" }),
      lead("a", { trade_name: "zeta" }),
      lead("c", { company_name: "Álfa", trade_name: "  " }),
    ];
    expect(cards.sort(compareLeadAgenda).map(({ id }) => id)).toEqual([
      "c",
      "a",
      "b",
    ]);
    expect(compareLeadAgenda(cards[0], cards[0])).toBe(0);
  });
});
