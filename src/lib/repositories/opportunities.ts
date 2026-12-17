import { getRepositories } from "./registry";
import type { OpportunitySummary } from "./contracts";

export function listOpportunityOptions() {
  return getRepositories().opportunities.listOpportunityOptions();
}

export function createOpportunityOption(type: "technology" | "service_type", name: string) {
  return getRepositories().opportunities.createOpportunityOption(type, name);
}

export function listOpportunities(
  query: string | null,
  companyId: string | null,
  status: string | null,
): Promise<Record<string, any>[]> {
  return getRepositories().opportunities.listOpportunities(query, companyId, status);
}

export function listOpportunitySummaries(
  query: string | null,
  companyId: string | null,
  status: string | null,
  range: { limit: number; offset: number; sort: "asc" | "desc" },
): Promise<OpportunitySummary[]> {
  return getRepositories().opportunities.listOpportunitySummaries(query, companyId, status, range);
}

export function createOpportunity(
  body: Record<string, unknown>,
): Promise<Record<string, any> | null> {
  return getRepositories().opportunities.createOpportunity(body);
}

export function changeOpportunityStatus(
  id: string,
  status: string,
  reason: string | null,
): Promise<Record<string, any> | null> {
  return getRepositories().opportunities.changeOpportunityStatus(
    id,
    status,
    reason,
  );
}

export function updateOpportunity(
  id: string,
  body: Record<string, unknown>,
): Promise<Record<string, any> | null> {
  return getRepositories().opportunities.updateOpportunity(id, body);
}

export function getOpportunity(
  id: string,
): Promise<Record<string, any> | null> {
  return getRepositories().opportunities.getOpportunity(id);
}
