import { getRepositories } from "./registry";
import type { CompanyContactOption, CompanySummary, CompanySummaryRange } from "./contracts";

export function listCompanies(
  search: string | null,
  active: boolean | null = null,
): Promise<Record<string, any>[]> {
  return getRepositories().companies.listCompanies(search, active);
}

export function listCompanySummaries(
  search: string | null,
  active: boolean | null = null,
  range?: CompanySummaryRange,
): Promise<CompanySummary[]> {
  return getRepositories().companies.listCompanySummaries(search, active, range);
}

export function listCompanyContactOptions(): Promise<CompanyContactOption[]> {
  return getRepositories().companies.listCompanyContactOptions();
}

export function listCompanyOptions(includeInactive = false): Promise<
  Array<{
    id: string;
    company_name: string;
    trade_name: string | null;
    is_active: boolean;
  }>
> {
  return getRepositories().companies.listCompanyOptions(includeInactive);
}

export function createCompany(
  body: Record<string, any>,
): Promise<Record<string, any>> {
  return getRepositories().companies.createCompany(body);
}

export function getCompany(
  id: string,
): Promise<{ company: Record<string, any> | undefined; found: boolean }> {
  return getRepositories().companies.getCompany(id);
}

export function updateCompany(
  id: string,
  body: Record<string, any>,
): Promise<Record<string, any> | null> {
  return getRepositories().companies.updateCompany(id, body);
}

export function deactivateCompany(
  id: string,
): Promise<{ found: boolean; row: unknown }> {
  return getRepositories().companies.deactivateCompany(id);
}
