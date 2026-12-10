import { describe, expect, it } from "vitest";
import { isOverdue, taskDisplayStatus } from "./task-status";

const now = new Date("2026-12-10T12:00:00.000Z");

describe("isOverdue", () => {
  it("considera vencida uma tarefa agendada antes do momento atual", () => {
    expect(
      isOverdue(
        { status: "Agendada", scheduled_at: "2026-12-10T11:59:59.000Z" },
        now,
      ),
    ).toBe(true);
  });

  it("não considera vencida uma tarefa agendada para o futuro", () => {
    expect(
      isOverdue(
        { status: "Agendada", scheduled_at: "2026-12-10T12:00:01.000Z" },
        now,
      ),
    ).toBe(false);
    expect(
      isOverdue({ status: "Agendada", scheduled_at: "2026-12-10T12:00:00.000Z" }, now),
    ).toBe(false);
  });

  it("ignora timestamp inválido", () => {
    expect(
      isOverdue({ status: "Agendada", scheduled_at: "amanhã" }, now),
    ).toBe(false);
  });
});

describe("taskDisplayStatus", () => {
  it("deriva Atrasada apenas para tarefas agendadas vencidas", () => {
    expect(
      taskDisplayStatus(
        { status: "Agendada", scheduled_at: "2026-12-09T12:00:00.000Z" },
        now,
      ),
    ).toBe("Atrasada");
    expect(
      taskDisplayStatus(
        { status: "Agendada", scheduled_at: "2026-12-11T12:00:00.000Z" },
        now,
      ),
    ).toBe("Agendada");
  });

  it("nunca converte status encerrados, mesmo com agendamento vencido", () => {
    const past = "2020-01-01T00:00:00.000Z";
    expect(taskDisplayStatus({ status: "Concluída", scheduled_at: past }, now)).toBe(
      "Concluída",
    );
    expect(taskDisplayStatus({ status: "Cancelada", scheduled_at: past }, now)).toBe(
      "Cancelada",
    );
  });

  it("preserva status desconhecido e timestamp inválido", () => {
    expect(taskDisplayStatus({ status: "Legado", scheduled_at: "x" }, now)).toBe(
      "Legado",
    );
  });
});
