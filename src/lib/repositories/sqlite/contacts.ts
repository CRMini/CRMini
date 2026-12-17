import { getDb } from "@/lib/db";
import { randomUUID } from "node:crypto";
import { contactAddress, contactPreferences } from "@/lib/contact-preferences";
import {
  normalizeEmailKey,
  normalizeLinkedInProfileUrl,
} from "@/lib/linkedin-connections";
import type {
  ContactImportInput,
  ContactImportOutcome,
  ContactListItem,
  ContactsRepository,
} from "../contracts";

export async function createContact(input: Record<string, any>) {
  if (input.lead_id) {
    return getDb().prepare(
      `INSERT INTO lead_contacts (id, lead_id, full_name, job_title, email, phone, mobile, birthday, linkedin_url, notes,
       owner_name, do_not_send, address_mode, street, street_number, complement, neighborhood, city, state, postal_code, country, is_primary)
       SELECT @id, l.id, @full_name, @job_title, @email, @phone, @mobile, @birthday, @linkedin_url, @notes,
       @owner_name, @do_not_send, @address_mode, @street, @street_number, @complement, @neighborhood, @city, @state, @postal_code, @country, @is_primary
       FROM leads l WHERE l.id = @lead_id AND l.is_active = 1 AND l.status <> 'Qualificado' RETURNING *`,
    ).get({ ...contactValues({ address_mode: "headquarters", ...input }), lead_id: input.lead_id, id: randomUUID() });
  }
  const result = getDb()
    .prepare(
      `INSERT INTO contacts (id, company_id, full_name, job_title, email, phone, mobile, birthday, linkedin_url, notes, is_primary,
        owner_name, do_not_send, address_mode, street, street_number, complement, neighborhood, city, state, postal_code, country)
       SELECT @id, c.id, @full_name, @job_title, @email, @phone, @mobile, @birthday, @linkedin_url, @notes, @is_primary,
        @owner_name, @do_not_send, @address_mode, @street, @street_number, @complement, @neighborhood, @city, @state, @postal_code, @country
       FROM companies c WHERE c.id = @company_id AND c.is_active = 1
       RETURNING *`,
    )
    .get({ ...contactValues(input), id: randomUUID(), company_id: input.company_id });
  return result;
}

function contactValues(input: Record<string, any>) {
  return {
    full_name: input.full_name.trim(), job_title: input.job_title || null,
    email: input.email || null, phone: input.phone || null, mobile: input.mobile || null,
    birthday: input.birthday || null, linkedin_url: input.linkedin_url || null,
    notes: input.notes || null, is_primary: input.is_primary ? 1 : 0,
    ...contactPreferences(input),
    ...Object.fromEntries(["street", "street_number", "complement", "neighborhood", "city", "state", "postal_code", "country"]
      .map((field) => [field, input[field] || null])),
  };
}

const leadAddressJoin = `FROM lead_contacts p JOIN leads l ON l.id = p.lead_id
  LEFT JOIN cities lc ON lc.id = l.city_id LEFT JOIN countries ln ON ln.id = l.country_id`;
const leadAddressSelect = `p.*, l.company_name, l.trade_name, i.name AS industry,
  l.street AS headquarters_street, l.street_number AS headquarters_street_number,
  l.complement AS headquarters_complement, l.neighborhood AS headquarters_neighborhood,
  lc.name AS headquarters_city, l.state AS headquarters_state,
  l.postal_code AS headquarters_postal_code, ln.name AS headquarters_country`;

export async function getContact(id: string): Promise<Record<string, any> | undefined> {
  const row = getDb().prepare(
    `SELECT p.*, c.company_name, c.trade_name, c.industry,
      c.street AS headquarters_street, c.street_number AS headquarters_street_number,
      c.complement AS headquarters_complement, c.neighborhood AS headquarters_neighborhood,
      c.city AS headquarters_city, c.state AS headquarters_state,
      c.postal_code AS headquarters_postal_code, c.country AS headquarters_country
     FROM contacts p JOIN companies c ON c.id = p.company_id WHERE p.id = @id`,
  ).get({ id }) as Record<string, any> | undefined;
  const found = row ?? getDb().prepare(
    `SELECT ${leadAddressSelect} ${leadAddressJoin}
     LEFT JOIN industries i ON i.id = l.industry_id WHERE p.id = ?`,
  ).get(id) as Record<string, any> | undefined;
  return found ? contactAddress({ ...found, is_primary: Boolean(found.is_primary),
    is_active: Boolean(found.is_active), do_not_send: Boolean(found.do_not_send) }) : undefined;
}

async function setContactActive(id: string, isActive: boolean): Promise<boolean> {
  const db = getDb();
  const table = db.prepare("SELECT 1 FROM contacts WHERE id = ?").get(id) ? "contacts" : "lead_contacts";
  const result = db.prepare(`UPDATE ${table} SET is_active = @active, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = @id`).run({ id, active: isActive ? 1 : 0 });
  return result.changes > 0 || Boolean(db.prepare(`SELECT 1 FROM ${table} WHERE id = ?`).get(id));
}
export const deactivateContact = (id: string) => setContactActive(id, false);
export const reactivateContact = (id: string) => setContactActive(id, true);

export async function updateContact(id: string, input: Record<string, any>) {
  const db = getDb();
  const table = db.prepare("SELECT 1 FROM contacts WHERE id = ?").get(id) ? "contacts" : "lead_contacts";
  const previous = db.prepare(`SELECT * FROM ${table} WHERE id = ?`).get(id) as Record<string, any> | undefined;
  if (!previous) return undefined;
  const result = db.prepare(
    `UPDATE ${table} SET full_name = @full_name, job_title = @job_title,
     email = @email, phone = @phone, mobile = @mobile, birthday = @birthday,
     linkedin_url = @linkedin_url, notes = @notes, is_primary = @is_primary,
     owner_name = @owner_name, do_not_send = @do_not_send, address_mode = @address_mode,
     street = @street, street_number = @street_number, complement = @complement,
     neighborhood = @neighborhood, city = @city, state = @state,
     postal_code = @postal_code, country = @country,
     updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = @id`,
  ).run({ ...contactValues({ ...previous, ...input }), id });
  return result.changes ? getContact(id) : undefined;
}

export async function listContacts(
  query: string | null,
  industry: string | null,
  includeInactive = false,
): Promise<Record<string, any>[]> {
  const rows = getDb()
    .prepare(
      `SELECT p.id, p.full_name, p.job_title, p.email, p.phone, p.mobile,
        p.birthday, p.linkedin_url, p.notes, p.is_primary, p.is_active, p.company_id,
       p.updated_at, c.company_name, c.trade_name, c.industry, c.logo_path
       FROM contacts p JOIN companies c ON c.id = p.company_id
       WHERE (@include_inactive = 1 OR p.is_active = 1)
         AND (@query IS NULL OR normalize(p.full_name) LIKE '%' || normalize(@query) || '%'
         OR normalize(p.email) LIKE '%' || normalize(@query) || '%' OR normalize(p.job_title) LIKE '%' || normalize(@query) || '%'
         OR normalize(p.phone) LIKE '%' || normalize(@query) || '%' OR normalize(p.mobile) LIKE '%' || normalize(@query) || '%'
         OR (phone_digits(@query) <> ''
           AND (phone_digits(p.phone) LIKE '%' || phone_digits(@query) || '%'
             OR phone_digits(p.mobile) LIKE '%' || phone_digits(@query) || '%'))
         OR normalize(c.company_name) LIKE '%' || normalize(@query) || '%' OR normalize(c.trade_name) LIKE '%' || normalize(@query) || '%')
         AND (@industry IS NULL OR c.industry = @industry)
       ORDER BY c.company_name, p.is_primary DESC, p.full_name`,
    )
    .all({ query, industry, include_inactive: includeInactive ? 1 : 0 }) as Record<string, any>[];
  const leadRows = getDb().prepare(
    `SELECT p.id, p.full_name, p.job_title, p.email, p.phone, p.mobile,
      p.birthday, p.linkedin_url, p.notes, p.is_primary, p.is_active, p.updated_at,
      p.lead_id, l.company_name, l.trade_name, i.name AS industry
     ${leadAddressJoin} LEFT JOIN industries i ON i.id = l.industry_id
     WHERE (@include_inactive = 1 OR p.is_active = 1)
       AND (@query IS NULL OR normalize(p.full_name) LIKE '%' || normalize(@query) || '%'
         OR normalize(p.email) LIKE '%' || normalize(@query) || '%'
         OR normalize(p.phone) LIKE '%' || normalize(@query) || '%'
         OR normalize(l.company_name) LIKE '%' || normalize(@query) || '%')
       AND (@industry IS NULL OR i.name = @industry)
     ORDER BY l.company_name, p.full_name`,
  ).all({ query, industry, include_inactive: includeInactive ? 1 : 0 }) as Record<string, any>[];
  return [...rows, ...leadRows].map((row) => ({ ...row, is_primary: Boolean(row.is_primary), is_active: Boolean(row.is_active) }));
}

/** Filtros aplicados em cada origem antes da ordenação e paginação globais. */
export async function listContactPage(
  query: string | null,
  industry: string | null,
  includeInactive: boolean,
  range: { limit: number; offset: number },
): Promise<ContactListItem[]> {
  const rows = getDb().prepare(
    `WITH combined AS (
      SELECT p.id, p.full_name, p.job_title, p.email, p.phone, p.mobile,
        p.linkedin_url, p.is_primary, p.is_active, p.updated_at, p.company_id,
        NULL AS lead_id, c.company_name, c.trade_name, c.industry, c.logo_path,
        0 AS source_rank
      FROM contacts p JOIN companies c ON c.id = p.company_id
      WHERE (@include_inactive = 1 OR p.is_active = 1)
        AND (@query IS NULL OR normalize(p.full_name) LIKE '%' || normalize(@query) || '%'
          OR normalize(p.email) LIKE '%' || normalize(@query) || '%'
          OR normalize(p.job_title) LIKE '%' || normalize(@query) || '%'
          OR normalize(p.phone) LIKE '%' || normalize(@query) || '%'
          OR normalize(p.mobile) LIKE '%' || normalize(@query) || '%'
          OR (phone_digits(@query) <> '' AND
            (phone_digits(p.phone) LIKE '%' || phone_digits(@query) || '%'
              OR phone_digits(p.mobile) LIKE '%' || phone_digits(@query) || '%'))
          OR normalize(c.company_name) LIKE '%' || normalize(@query) || '%'
          OR normalize(c.trade_name) LIKE '%' || normalize(@query) || '%')
        AND (@industry IS NULL OR c.industry = @industry)
      UNION ALL
      SELECT p.id, p.full_name, p.job_title, p.email, p.phone, p.mobile,
        p.linkedin_url, p.is_primary, p.is_active, p.updated_at, NULL AS company_id,
        p.lead_id, l.company_name, l.trade_name, i.name AS industry,
        NULL AS logo_path, 1 AS source_rank
      FROM lead_contacts p JOIN leads l ON l.id = p.lead_id
      LEFT JOIN industries i ON i.id = l.industry_id
      WHERE (@include_inactive = 1 OR p.is_active = 1)
        AND (@query IS NULL OR normalize(p.full_name) LIKE '%' || normalize(@query) || '%'
          OR normalize(p.email) LIKE '%' || normalize(@query) || '%'
          OR normalize(p.phone) LIKE '%' || normalize(@query) || '%'
          OR normalize(l.company_name) LIKE '%' || normalize(@query) || '%')
        AND (@industry IS NULL OR i.name = @industry)
    )
    SELECT id, full_name, job_title, email, phone, mobile, linkedin_url,
      is_primary, is_active, updated_at, company_id, lead_id, company_name,
      trade_name, industry, logo_path
    FROM combined
    ORDER BY company_name, is_primary DESC, full_name, id, source_rank
    LIMIT @limit OFFSET @offset`,
  ).all({
    query, industry, include_inactive: includeInactive ? 1 : 0,
    limit: range.limit, offset: range.offset,
  }) as Array<Omit<ContactListItem, "is_primary" | "is_active"> & { is_primary: number; is_active: number }>;
  return rows.map((row) => ({
    ...row, is_primary: Boolean(row.is_primary), is_active: Boolean(row.is_active),
  }));
}

const COMPANY_QUERY_BLOCK = 400;

/**
 * Planeja uma importação sem gravar nada. Valida, na ordem: nome vazio/só
 * espaços ou >200; empresa inexistente/inativa; duplicata forte (URL global ou
 * e-mail na mesma empresa); duplicata dentro do próprio lote; senão would_import.
 */
export async function planContactImport(
  items: ContactImportInput[],
): Promise<ContactImportOutcome[]> {
  if (items.length === 0) return [];

  const db = getDb();

  const activeContacts = db
    .prepare(
      `SELECT id, company_id, linkedin_url, email FROM contacts
       WHERE is_active = 1 AND (linkedin_url IS NOT NULL OR email IS NOT NULL)`,
    )
    .all() as Array<{
    id: string;
    company_id: string;
    linkedin_url: string | null;
    email: string | null;
  }>;

  const urlToContactId = new Map<string, string>();
  const companyEmailToContactId = new Map<string, string>();
  for (const contact of activeContacts) {
    const urlKey = normalizeLinkedInProfileUrl(contact.linkedin_url);
    if (urlKey) urlToContactId.set(urlKey, contact.id);
    const emailKey = normalizeEmailKey(contact.email);
    if (emailKey) {
      companyEmailToContactId.set(`${contact.company_id}|${emailKey}`, contact.id);
    }
  }

  const companyIds = [...new Set(items.map((item) => item.companyId).filter(Boolean))];
  const activeCompanyIds = new Set<string>();
  for (let offset = 0; offset < companyIds.length; offset += COMPANY_QUERY_BLOCK) {
    const block = companyIds.slice(offset, offset + COMPANY_QUERY_BLOCK);
    const placeholders = block.map(() => "?").join(",");
    const rows = db
      .prepare(`SELECT id FROM companies WHERE is_active = 1 AND id IN (${placeholders})`)
      .all(...block) as Array<{ id: string }>;
    for (const row of rows) activeCompanyIds.add(row.id);
  }

  const batchUrls = new Set<string>();
  const batchCompanyEmails = new Set<string>();

  const outcomes: ContactImportOutcome[] = [];
  for (const item of items) {
    const trimmedName = (item.fullName ?? "").trim();
    if (!trimmedName || trimmedName.length > 200) {
      outcomes.push({ rowId: item.rowId, status: "invalid_name" });
      continue;
    }
    if (!activeCompanyIds.has(item.companyId)) {
      outcomes.push({ rowId: item.rowId, status: "invalid_company" });
      continue;
    }

    const urlKey = normalizeLinkedInProfileUrl(item.linkedinUrl);
    if (urlKey && urlToContactId.has(urlKey)) {
      outcomes.push({
        rowId: item.rowId,
        status: "duplicate",
        existingContactId: urlToContactId.get(urlKey),
      });
      continue;
    }

    const emailKey = normalizeEmailKey(item.email);
    if (emailKey) {
      const existing = companyEmailToContactId.get(`${item.companyId}|${emailKey}`);
      if (existing) {
        outcomes.push({
          rowId: item.rowId,
          status: "duplicate",
          existingContactId: existing,
        });
        continue;
      }
    }

    if (urlKey) {
      if (batchUrls.has(urlKey)) {
        outcomes.push({ rowId: item.rowId, status: "duplicate_in_batch" });
        continue;
      }
      batchUrls.add(urlKey);
    }
    if (emailKey) {
      const key = `${item.companyId}|${emailKey}`;
      if (batchCompanyEmails.has(key)) {
        outcomes.push({ rowId: item.rowId, status: "duplicate_in_batch" });
        continue;
      }
      batchCompanyEmails.add(key);
    }

    outcomes.push({ rowId: item.rowId, status: "would_import" });
  }

  return outcomes;
}

export async function createContactsBatch(
  items: ContactImportInput[],
): Promise<ContactImportOutcome[]> {
  const planned = await planContactImport(items);
  const db = getDb();
  const insertContact = db.prepare(
    `INSERT INTO contacts (id, company_id, full_name, job_title, email, linkedin_url, notes, is_primary)
     SELECT @id, c.id, @full_name, @job_title, @email, @linkedin_url, NULL, 0
     FROM companies c WHERE c.id = @company_id AND c.is_active = 1
     RETURNING id`,
  );
  const run = db.transaction((): ContactImportOutcome[] => {
    const outcomes: ContactImportOutcome[] = [];
    for (let index = 0; index < planned.length; index += 1) {
      const outcome = planned[index];
      if (outcome.status !== "would_import") {
        outcomes.push(outcome);
        continue;
      }
      const item = items[index];
      const inserted = insertContact.get({
        id: randomUUID(),
        company_id: item.companyId,
        full_name: item.fullName.trim(),
        job_title: item.jobTitle || null,
        email: item.email || null,
        linkedin_url: item.linkedinUrl || null,
      }) as { id: string } | undefined;
      if (!inserted) {
        outcomes.push({ rowId: item.rowId, status: "invalid_company" });
      } else {
        outcomes.push({
          rowId: item.rowId,
          status: "imported",
          contactId: inserted.id,
        });
      }
    }
    return outcomes;
  });
  return run();
}

export const sqliteContactsRepository: ContactsRepository = {
  createContact,
  getContact,
  deactivateContact,
  reactivateContact,
  updateContact,
  listContacts,
  listContactPage,
  planContactImport,
  createContactsBatch,
};
