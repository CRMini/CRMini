import type { DashboardMetrics } from "@/lib/dashboard-metrics";
import type {
  LeadReference,
  LeadReferenceType,
} from "@/lib/lead-references";
import type { RecentOpportunity } from "@/lib/recent-opportunities";

/**
 * Contratos públicos da camada de persistência.
 *
 * As assinaturas reproduzem exatamente as funções exportadas pelos módulos de
 * repositório atuais; os consumidores continuam importando os módulos públicos
 * e a implementação concreta fica a cargo do provedor selecionado.
 */

export type EventListFilters = {
  companyId?: string | null;
  opportunityId?: string | null;
  type?: string | null;
  limit?: number | null;
};

export type ContactImportInput = {
  rowId: number;
  companyId: string;
  fullName: string;
  jobTitle?: string | null;
  email?: string | null;
  linkedinUrl?: string | null;
};

export type ContactImportStatus =
  | "imported"
  | "would_import"
  | "duplicate"
  | "duplicate_in_batch"
  | "invalid_company"
  | "invalid_name";

export type ContactImportOutcome = {
  rowId: number;
  status: ContactImportStatus;
  contactId?: string;
  existingContactId?: string;
};

export type TaskContext =
  | { type: "company"; id: string }
  | { type: "contact"; id: string }
  | { type: "opportunity"; id: string }
  | { type: "lead"; id: string };

export type CreateTaskInput = {
  contact_type: string;
  subject: string;
  description?: string | null;
  responsible?: string | null;
  scheduled_at: string;
  /** Duração estimada da atividade em minutos; opcional e maior que zero. */
  duration_minutes?: number | string | null;
  /** Contexto principal da tarefa (empresa, contato, oportunidade ou lead). */
  context?: TaskContext;
  /** Contato relacionado opcional; aceito apenas com contexto `company`. */
  related_contact_id?: string;
  /** Legacy company context accepted for existing API clients. */
  company_id?: string;
  /** Legacy company context accepted for existing API clients. */
  contact_id?: string;
};

/**
 * Campos editáveis de uma tarefa existente. O contexto não é editável: ele
 * permanece o vínculo gravado na criação. Campos ausentes são limpos.
 */
export type UpdateTaskInput = {
  contact_type: string;
  subject: string;
  description?: string | null;
  responsible?: string | null;
  duration_minutes?: number | string | null;
  scheduled_at: string;
};

export type CompanyContactOption = {
  id: string;
  company_name: string;
  is_active: boolean;
  contacts: Array<{ id: string; full_name: string }>;
};

export type CompanySummary = {
  id: string;
  company_name: string;
  trade_name: string | null;
  industry: string | null;
  phone: string | null;
  email: string | null;
  logo_path: string | null;
  is_active: boolean;
  last_contact_at: string | null;
  contact_name: string | null;
  contact_email: string | null;
};

export type CompanySummaryRange = { limit: number; offset: number };

export interface CompaniesRepository {
  listCompanies(search: string | null, active?: boolean | null): Promise<Record<string, any>[]>;
  listCompanySummaries(search: string | null, active?: boolean | null, range?: CompanySummaryRange): Promise<CompanySummary[]>;
  listCompanyContactOptions(): Promise<CompanyContactOption[]>;
  listCompanyOptions(includeInactive?: boolean): Promise<
    Array<{
      id: string;
      company_name: string;
      trade_name: string | null;
      is_active: boolean;
    }>
  >;
  createCompany(body: Record<string, any>): Promise<Record<string, any>>;
  getCompany(
    id: string,
  ): Promise<{ company: Record<string, any> | undefined; found: boolean }>;
  updateCompany(
    id: string,
    body: Record<string, any>,
  ): Promise<Record<string, any> | null>;
  deactivateCompany(id: string): Promise<{ found: boolean; row: unknown }>;
}

export interface ContactsRepository {
  createContact(input: Record<string, any>): Promise<unknown>;
  getContact(id: string): Promise<Record<string, any> | undefined>;
  deactivateContact(id: string): Promise<boolean>;
  reactivateContact(id: string): Promise<boolean>;
  updateContact(
    id: string,
    input: Record<string, any>,
  ): Promise<Record<string, any> | undefined>;
  listContacts(
    query: string | null,
    industry: string | null,
    includeInactive?: boolean,
  ): Promise<Record<string, any>[]>;
  listContactPage(
    query: string | null,
    industry: string | null,
    includeInactive: boolean,
    range: { limit: number; offset: number },
  ): Promise<ContactListItem[]>;
  planContactImport(
    items: ContactImportInput[],
  ): Promise<ContactImportOutcome[]>;
  createContactsBatch(
    items: ContactImportInput[],
  ): Promise<ContactImportOutcome[]>;
}

export type ContactListItem = {
  id: string;
  full_name: string;
  job_title: string | null;
  email: string | null;
  phone: string | null;
  mobile: string | null;
  linkedin_url: string | null;
  is_primary: boolean;
  is_active: boolean;
  updated_at: string;
  company_id: string | null;
  lead_id: string | null;
  company_name: string;
  trade_name: string | null;
  industry: string | null;
  logo_path: string | null;
};

export interface OpportunitiesRepository {
  listOpportunityOptions(): Promise<{ technology: string[]; service_type: string[] }>;
  createOpportunityOption(type: "technology" | "service_type", name: string): Promise<string | null>;
  listOpportunities(
    query: string | null,
    companyId: string | null,
    status: string | null,
  ): Promise<Record<string, any>[]>;
  listOpportunitySummaries(
    query: string | null,
    companyId: string | null,
    status: string | null,
    range: { limit: number; offset: number; sort: "asc" | "desc" },
  ): Promise<OpportunitySummary[]>;
  createOpportunity(
    body: Record<string, unknown>,
  ): Promise<Record<string, any> | null>;
  changeOpportunityStatus(
    id: string,
    status: string,
    reason: string | null,
  ): Promise<Record<string, any> | null>;
  updateOpportunity(
    id: string,
    body: Record<string, unknown>,
  ): Promise<Record<string, any> | null>;
  getOpportunity(id: string): Promise<Record<string, any> | null>;
}

export type OpportunitySummary = {
  id: string;
  name: string;
  company_id: string;
  contact_id: string;
  company_name: string;
  contact_name: string;
  status: string;
  value: string | null;
  currency: string;
  opened_at: string;
  expected_close_at: string | null;
  service_type: string | null;
  technology: string | null;
};

export interface TasksRepository {
  listTasks(
    start: string | null,
    end: string | null,
    status: string | null,
    leadId?: string | null,
    companyId?: string | null,
    opportunityId?: string | null,
    range?: TaskPageRange,
  ): Promise<Record<string, any>[]>;
  listTaskContextOptions(start: string | null, end: string | null): Promise<TaskContextOption[]>;
  getTask(id: string): Promise<Record<string, any> | null>;
  createTask(
    body: CreateTaskInput,
  ): Promise<Record<string, any> | null>;
  updateTask(
    id: string,
    body: UpdateTaskInput,
  ): Promise<Record<string, any> | null>;
  updateTaskStatus(
    id: string,
    status: unknown,
  ): Promise<Record<string, any> | null>;
}

export type TaskPageRange = {
  limit: number;
  offset: number;
  contextType?: TaskContext["type"] | null;
  contextId?: string | null;
  contactType?: string | null;
};

export type TaskContextOption = {
  type: TaskContext["type"];
  id: string;
  label: string;
};

export interface EventsRepository {
  listEvents(filters?: EventListFilters): Promise<Record<string, any>[]>;
  getEvent(id: string): Promise<Record<string, any> | null>;
  createEvent(
    body: Record<string, unknown>,
  ): Promise<Record<string, any> | null>;
  updateEvent(
    id: string,
    body: Record<string, unknown>,
  ): Promise<Record<string, any> | null>;
  deactivateEvent(id: string): Promise<Record<string, any> | null>;
}

export type LeadConversionResult = {
  company_id: string;
  contact_id: string;
  opportunity_id: string;
};

export type LeadStatusHistoryEntry = {
  id: string;
  lead_id: string;
  from_status: string | null;
  to_status: string;
  changed_at: string;
  event_order: number;
  disqualification_reason_snapshot: string | null;
};

export interface LeadsRepository {
  /** Resumo com next_activity_at/meeting_at (instantes de tarefas Agendada ou null). */
  listLeads(
    search: string | null,
    statuses: string[] | null,
    range?: { limit: number; offset: number },
  ): Promise<Record<string, any>[]>;
  listLeadReferences(): Promise<Record<LeadReferenceType, LeadReference[]>>;
  createLeadReference(
    type: LeadReferenceType,
    name: string,
  ): Promise<LeadReference | null>;
  createLead(body: Record<string, unknown>): Promise<{ id: string } | null>;
  getLead(id: string): Promise<Record<string, any> | null>;
  updateLead(
    id: string,
    body: Record<string, unknown>,
  ): Promise<Record<string, any> | null>;
  listLeadStatusHistory(
    id: string,
  ): Promise<LeadStatusHistoryEntry[] | null>;
  convertLead(
    id: string,
    opportunity: Record<string, unknown>,
  ): Promise<LeadConversionResult | null>;
}

export interface SettingsRepository {
  getUserName(): Promise<string | null>;
  saveUserName(name: string | null): Promise<void>;
}

/** Contrato read-only consumido pelo painel, independente do banco. */
export interface DashboardRepository {
  getMetrics(): Promise<DashboardMetrics>;
  getRecentOpportunities(): Promise<RecentOpportunity[]>;
}
