import { describe, expect, it } from "vitest";
import { leadDuration } from "./lead-duration";

const created = "2026-03-01T02:00:00Z";
function entry(order: number, from: string | null, to: string, time: string) {
  return {
    id: String(order),
    lead_id: "l",
    event_order: order,
    from_status: from,
    to_status: to,
    changed_at: time,
    disqualification_reason_snapshot: null,
  };
}
const initial = entry(1, null, "Novo", created);

describe("dias por fase do Lead", () => {
  it("conta viradas em São Paulo, soma reentradas e inclui a fase atual", () => {
    const result = leadDuration(
      [
        initial,
        entry(2, "Novo", "Em contato", "2026-03-01T04:00:00Z"),
        entry(3, "Em contato", "Novo", "2026-03-02T02:59:59Z"),
      ],
      created,
      new Date("2026-03-03T03:00:00Z"),
    );
    expect(result.partial).toBe(false);
    expect(result.visits.map((v) => v.days)).toEqual([1, 0, 2]);
    expect(result.totals.get("Novo")).toBe(3);
    expect(result.totals.get("Em contato")).toBe(0);
    expect(result.totals.has("Qualificando")).toBe(false);
  });

  it("conta só a partir do primeiro registro migrado e encerra na conversão", () => {
    const result = leadDuration(
      [
        entry(1, null, "Desqualificado", created),
        entry(2, "Desqualificado", "Qualificado", "2026-03-01T03:00:00Z"),
      ],
      "2024-01-01T00:00:00Z",
      new Date("2026-12-01"),
    );
    expect(result.partial).toBe(true);
    expect(result.visits.map((v) => v.days)).toEqual([1, 0]);
    expect(leadDuration([initial], "2025-01-01").partial).toBe(true);
  });

  it("não inventa intervalos ausentes, inválidos ou invertidos", () => {
    expect(leadDuration([], created).totals.size).toBe(0);
    for (const next of [
      entry(2, "Novo", "Em contato", ""),
      entry(2, "Novo", "Em contato", "2025-03-01T00:00:00Z"),
      entry(3, "Novo", "Em contato", "2026-03-02T00:00:00Z"),
    ]) {
      const result = leadDuration([initial, next], created);
      expect(result.partial).toBe(true);
      expect(result.totals.has("Novo")).toBe(false);
    }
  });
});
