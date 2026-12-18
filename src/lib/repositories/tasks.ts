import { getRepositories } from "./registry";
import type { CreateTaskInput, TaskContextOption, TaskPageRange, UpdateTaskInput } from "./contracts";

export function listTasks(
  start: string | null,
  end: string | null,
  status: string | null,
  leadId: string | null = null,
  companyId: string | null = null,
  opportunityId: string | null = null,
  range?: TaskPageRange,
): Promise<Record<string, any>[]> {
  return range
    ? getRepositories().tasks.listTasks(start, end, status, leadId, companyId, opportunityId, range)
    : getRepositories().tasks.listTasks(start, end, status, leadId, companyId, opportunityId);
}

export function listTaskContextOptions(start: string | null, end: string | null): Promise<TaskContextOption[]> {
  return getRepositories().tasks.listTaskContextOptions(start, end);
}

export function getTask(id: string): Promise<Record<string, any> | null> {
  return getRepositories().tasks.getTask(id);
}

export function createTask(
  body: CreateTaskInput,
): Promise<Record<string, any> | null> {
  return getRepositories().tasks.createTask(body);
}

export function updateTask(
  id: string,
  body: UpdateTaskInput,
): Promise<Record<string, any> | null> {
  return getRepositories().tasks.updateTask(id, body);
}

export function updateTaskStatus(
  id: string,
  status: unknown,
): Promise<Record<string, any> | null> {
  return getRepositories().tasks.updateTaskStatus(id, status);
}
