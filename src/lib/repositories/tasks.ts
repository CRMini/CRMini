import { getRepositories } from "./registry";
import type { CreateTaskInput } from "./contracts";

export function listTasks(
  start: string | null,
  end: string | null,
  status: string | null,
): Promise<Record<string, any>[]> {
  return getRepositories().tasks.listTasks(start, end, status);
}

export function createTask(
  body: CreateTaskInput,
): Promise<Record<string, any> | null> {
  return getRepositories().tasks.createTask(body);
}

export function updateTaskStatus(
  id: string,
  status: unknown,
): Promise<Record<string, any> | null> {
  return getRepositories().tasks.updateTaskStatus(id, status);
}
