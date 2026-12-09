import type {
  CompaniesRepository,
  ContactsRepository,
  DashboardRepository,
  EventsRepository,
  LeadsRepository,
  OpportunitiesRepository,
  SettingsRepository,
  TasksRepository,
} from "./contracts";
import { postgresCompaniesRepository } from "./postgres/companies";
import { postgresContactsRepository } from "./postgres/contacts";
import { postgresDashboardRepository } from "./postgres/dashboard";
import { postgresEventsRepository } from "./postgres/events";
import { postgresLeadsRepository } from "./postgres/leads";
import { postgresOpportunitiesRepository } from "./postgres/opportunities";
import { postgresSettingsRepository } from "./postgres/settings";
import { postgresTasksRepository } from "./postgres/tasks";
import {
  resolvePersistenceProvider,
  type PersistenceProvider,
} from "./provider";
import { sqliteCompaniesRepository } from "./sqlite/companies";
import { sqliteContactsRepository } from "./sqlite/contacts";
import { sqliteDashboardRepository } from "./sqlite/dashboard";
import { sqliteEventsRepository } from "./sqlite/events";
import { sqliteLeadsRepository } from "./sqlite/leads";
import { sqliteOpportunitiesRepository } from "./sqlite/opportunities";
import { sqliteSettingsRepository } from "./sqlite/settings";
import { sqliteTasksRepository } from "./sqlite/tasks";

/** Conjunto completo de repositórios por domínio. */
export interface Repositories {
  companies: CompaniesRepository;
  contacts: ContactsRepository;
  opportunities: OpportunitiesRepository;
  tasks: TasksRepository;
  events: EventsRepository;
  leads: LeadsRepository;
  settings: SettingsRepository;
  dashboard: DashboardRepository;
}

function createSqliteRepositories(): Repositories {
  return {
    companies: sqliteCompaniesRepository,
    contacts: sqliteContactsRepository,
    opportunities: sqliteOpportunitiesRepository,
    tasks: sqliteTasksRepository,
    events: sqliteEventsRepository,
    leads: sqliteLeadsRepository,
    settings: sqliteSettingsRepository,
    dashboard: sqliteDashboardRepository,
  };
}

function createPostgresRepositories(): Repositories {
  return {
    companies: postgresCompaniesRepository,
    contacts: postgresContactsRepository,
    opportunities: postgresOpportunitiesRepository,
    tasks: postgresTasksRepository,
    events: postgresEventsRepository,
    leads: postgresLeadsRepository,
    settings: postgresSettingsRepository,
    dashboard: postgresDashboardRepository,
  };
}

let repositories: Repositories | undefined;

/** Resolve o conjunto de repositórios uma única vez por processo. */
export function getRepositories(): Repositories {
  if (repositories) return repositories;

  const provider: PersistenceProvider = resolvePersistenceProvider();

  switch (provider) {
    case "sqlite":
      repositories = createSqliteRepositories();
      break;
    case "postgres":
      repositories = createPostgresRepositories();
      break;
    default: {
      const unsupported: never = provider;
      throw new Error(
        `Driver de persistência sem implementação: "${unsupported}".`,
      );
    }
  }

  return repositories;
}
