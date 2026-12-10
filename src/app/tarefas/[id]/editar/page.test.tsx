import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const { TasksView } = vi.hoisted(() => ({
  TasksView: vi.fn(() => <div data-testid="tasks-view" />),
}));

vi.mock("@/components/tasks-view", () => ({ default: TasksView }));

import EditTaskPage from "./page";

afterEach(() => cleanup());

describe("Página de edição de tarefa", () => {
  it("encaminha o identificador da tarefa à visão", async () => {
    render(await EditTaskPage({ params: Promise.resolve({ id: "task-1" }) }));

    expect(TasksView).toHaveBeenCalledWith(
      { mode: "edit", taskId: "task-1" },
      undefined,
    );
    expect(screen.getByTestId("tasks-view")).toBeInTheDocument();
  });
});
