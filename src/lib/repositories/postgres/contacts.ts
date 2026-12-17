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
import { getPostgresPool, withPostgresTransaction } from "./connection";

/**
 * Espelha o timestamp UTC gravado pelos defaults do schema (database/postgresql/init.sql):
 * "YYYY-MM-DDTHH:MM:SS.sssZ", comparável lexicograficamente.
 */
const nowUtcSql = `to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`;

export async function createContact(
  input: Record<string, any>,
): Promise<Record<string, any> | undefined> {
  const prefs = contactPreferences({ address_mode: input.lead_id ? "headquarters" : "own", ...input });
  const values = [randomUUID(), input.full_name.trim(), input.job_title || null,
    input.email || null, input.phone || null, input.mobile || null, input.birthday || null,
    input.linkedin_url || null, input.notes || null, input.is_primary ? 1 : 0,
    prefs.owner_name, prefs.do_not_send, prefs.address_mode,
    ...addressFields.map((field) => input[field] || null), input.lead_id || input.company_id];
  // Só insere quando a empresa existe e está ativa; quando o INSERT ... SELECT
  // não produz linha, nenhum contato é gravado (como no SQLite).
  const result = await getPostgresPool().query<Record<string, any>>(
    `INSERT INTO ${input.lead_id ? "lead_contacts" : "contacts"}
     (id, ${input.lead_id ? "lead_id" : "company_id"}, full_name, job_title, email, phone, mobile, birthday, linkedin_url, notes, is_primary,
      owner_name, do_not_send, address_mode, ${addressFields.join(", ")})
     SELECT $1, c.id, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13,
       $14, $15, $16, $17, $18, $19, $20, $21
     FROM ${input.lead_id ? "leads" : "companies"} c WHERE c.id = $22 AND c.is_active = 1
       ${input.lead_id ? "AND c.status <> 'Qualificado'" : ""}
     RETURNING *`,
    values,
  );
  return result.rows[0];
}

const addressFields = ["street", "street_number", "complement", "neighborhood", "city", "state", "postal_code", "country"];
const leadAddressJoin = `FROM lead_contacts p JOIN leads l ON l.id = p.lead_id
  LEFT JOIN cities lc ON lc.id = l.city_id LEFT JOIN countries ln ON ln.id = l.country_id`;
const leadAddressSelect = `p.*, l.company_name, l.trade_name, i.name AS industry,
  l.street AS headquarters_street, l.street_number AS headquarters_street_number,
  l.complement AS headquarters_complement, l.neighborhood AS headquarters_neighborhood,
  lc.name AS headquarters_city, l.state AS headquarters_state,
  l.postal_code AS headquarters_postal_code, ln.name AS headquarters_country`;

export async function getContact(
  id: string,
): Promise<Record<string, any> | undefined> {
  const result = await getPostgresPool().query<Record<string, any>>(
    `SELECT p.*, c.company_name, c.trade_name, c.industry,
      c.street AS headquarters_street, c.street_number AS headquarters_street_number,
      c.complement AS headquarters_complement, c.neighborhood AS headquarters_neighborhood,
      c.city AS headquarters_city, c.state AS headquarters_state,
      c.postal_code AS headquarters_postal_code, c.country AS headquarters_country
     FROM contacts p JOIN companies c ON c.id = p.company_id WHERE p.id = $1`,
    [id],
  );
  const leadResult = result.rows[0] ? null : await getPostgresPool().query<Record<string, any>>(
    `SELECT ${leadAddressSelect} ${leadAddressJoin}
     LEFT JOIN industries i ON i.id = l.industry_id WHERE p.id = $1`, [id],
  );
  const row = result.rows[0] ?? leadResult?.rows[0];
  return row
    ? contactAddress({
        ...row,
        is_primary: Boolean(row.is_primary),
        is_active: Boolean(row.is_active),
        do_not_send: Boolean(row.do_not_send),
      })
    : undefined;
}

async function setContactActive(
  id: string,
  isActive: boolean,
): Promise<boolean> {
  const pool = getPostgresPool();
  const company = await pool.query("SELECT 1 FROM contacts WHERE id = $1", [id]);
  const result = await pool.query(
    `UPDATE ${company.rowCount ? "contacts" : "lead_contacts"} SET is_active = $1, updated_at = ${nowUtcSql} WHERE id = $2 RETURNING id`,
    [isActive ? 1 : 0, id],
  );
  return (result.rowCount ?? 0) > 0;
}
export const deactivateContact = (id: string) => setContactActive(id, false);
export const reactivateContact = (id: string) => setContactActive(id, true);

export async function updateContact(
  id: string,
  input: Record<string, any>,
): Promise<Record<string, any> | undefined> {
  const pool = getPostgresPool();
  const company = await pool.query("SELECT 1 FROM contacts WHERE id = $1", [id]);
  const table = company.rowCount ? "contacts" : "lead_contacts";
  const previous = await pool.query<Record<string, any>>(`SELECT * FROM ${table} WHERE id = $1`, [id]);
  if (!previous.rows[0]) return undefined;
  const merged = { ...previous.rows[0], ...input };
  const prefs = contactPreferences(merged);
  const result = await pool.query(
    `UPDATE ${table} SET full_name = $1, job_title = $2,
     email = $3, phone = $4, mobile = $5, birthday = $6,
     linkedin_url = $7, notes = $8, is_primary = $9,
     owner_name = $10, do_not_send = $11, address_mode = $12,
     street = $13, street_number = $14, complement = $15,
     neighborhood = $16, city = $17, state = $18, postal_code = $19, country = $20,
     updated_at = ${nowUtcSql} WHERE id = $21 RETURNING id`,
    [
      merged.full_name.trim(),
      merged.job_title || null,
      merged.email || null,
      merged.phone || null,
      merged.mobile || null,
      merged.birthday || null,
      merged.linkedin_url || null,
      merged.notes || null,
      merged.is_primary ? 1 : 0,
      prefs.owner_name, prefs.do_not_send, prefs.address_mode,
      ...addressFields.map((field) => merged[field] || null),
      id,
    ],
  );
  if (result.rowCount === 0) return undefined;
  return getContact(id);
}

export async function listContacts(
  query: string | null,
  industry: string | null,
  includeInactive = false,
): Promise<Record<string, any>[]> {
  const result = await getPostgresPool().query<Record<string, any>>(
    `SELECT p.id, p.full_name, p.job_title, p.email, p.phone, p.mobile,
       p.birthday, p.linkedin_url, p.notes, p.is_primary, p.is_active, p.updated_at, p.company_id,
       c.company_name, c.trade_name, c.industry, c.logo_path
     FROM contacts p JOIN companies c ON c.id = p.company_id
     WHERE ($1::int = 1 OR p.is_active = 1)
       AND ($2::text IS NULL
         OR crm_normalize(p.full_name) LIKE '%' || crm_normalize($2::text) || '%'
         OR crm_normalize(p.email) LIKE '%' || crm_normalize($2::text) || '%'
         OR crm_normalize(p.job_title) LIKE '%' || crm_normalize($2::text) || '%'
         OR crm_normalize(p.phone) LIKE '%' || crm_normalize($2::text) || '%'
         OR crm_normalize(p.mobile) LIKE '%' || crm_normalize($2::text) || '%'
         OR (crm_phone_digits($2::text) <> ''
           AND (crm_phone_digits(p.phone) LIKE '%' || crm_phone_digits($2::text) || '%'
             OR crm_phone_digits(p.mobile) LIKE '%' || crm_phone_digits($2::text) || '%'))
         OR crm_normalize(c.company_name) LIKE '%' || crm_normalize($2::text) || '%'
         OR crm_normalize(c.trade_name) LIKE '%' || crm_normalize($2::text) || '%')
       AND ($3::text IS NULL OR c.industry = $3::text)
     ORDER BY c.company_name, p.is_primary DESC, p.full_name`,
    [includeInactive ? 1 : 0, query, industry],
  );
  const leads = await getPostgresPool().query<Record<string, any>>(
    `SELECT p.id, p.full_name, p.job_title, p.email, p.phone, p.mobile,
       p.birthday, p.linkedin_url, p.notes, p.is_primary, p.is_active, p.updated_at,
       p.lead_id, l.company_name, l.trade_name, i.name AS industry
     ${leadAddressJoin} LEFT JOIN industries i ON i.id = l.industry_id
     WHERE ($1::int = 1 OR p.is_active = 1)
       AND ($2::text IS NULL OR crm_normalize(p.full_name) LIKE '%' || crm_normalize($2::text) || '%'
         OR crm_normalize(p.email) LIKE '%' || crm_normalize($2::text) || '%'
         OR crm_normalize(p.phone) LIKE '%' || crm_normalize($2::text) || '%'
         OR crm_normalize(l.company_name) LIKE '%' || crm_normalize($2::text) || '%')
       AND ($3::text IS NULL OR i.name = $3::text)
     ORDER BY l.company_name, p.full_name`,
    [includeInactive ? 1 : 0, query, industry],
  );
  return [...result.rows, ...leads.rows].map((row) => ({
    ...row,
    is_primary: Boolean(row.is_primary),
    is_active: Boolean(row.is_active),
  }));
}

export async function listContactPage(
  query: string | null,
  industry: string | null,
  includeInactive: boolean,
  range: { limit: number; offset: number },
): Promise<ContactListItem[]> {
  const result = await getPostgresPool().query<Omit<ContactListItem, "is_primary" | "is_active"> & { is_primary: number; is_active: number }>(
    `WITH combined AS (
      SELECT p.id, p.full_name, p.job_title, p.email, p.phone, p.mobile,
        p.linkedin_url, p.is_primary, p.is_active, p.updated_at, p.company_id,
        NULL::text AS lead_id, c.company_name, c.trade_name, c.industry, c.logo_path,
        0 AS source_rank
      FROM contacts p JOIN companies c ON c.id = p.company_id
      WHERE ($1::int = 1 OR p.is_active = 1)
        AND ($2::text IS NULL OR crm_normalize(p.full_name) LIKE '%' || crm_normalize($2::text) || '%'
          OR crm_normalize(p.email) LIKE '%' || crm_normalize($2::text) || '%'
          OR crm_normalize(p.job_title) LIKE '%' || crm_normalize($2::text) || '%'
          OR crm_normalize(p.phone) LIKE '%' || crm_normalize($2::text) || '%'
          OR crm_normalize(p.mobile) LIKE '%' || crm_normalize($2::text) || '%'
          OR (crm_phone_digits($2::text) <> '' AND
            (crm_phone_digits(p.phone) LIKE '%' || crm_phone_digits($2::text) || '%'
              OR crm_phone_digits(p.mobile) LIKE '%' || crm_phone_digits($2::text) || '%'))
          OR crm_normalize(c.company_name) LIKE '%' || crm_normalize($2::text) || '%'
          OR crm_normalize(c.trade_name) LIKE '%' || crm_normalize($2::text) || '%')
        AND ($3::text IS NULL OR c.industry = $3::text)
      UNION ALL
      SELECT p.id, p.full_name, p.job_title, p.email, p.phone, p.mobile,
        p.linkedin_url, p.is_primary, p.is_active, p.updated_at, NULL::text AS company_id,
        p.lead_id, l.company_name, l.trade_name, i.name AS industry,
        NULL::text AS logo_path, 1 AS source_rank
      FROM lead_contacts p JOIN leads l ON l.id = p.lead_id
      LEFT JOIN industries i ON i.id = l.industry_id
      WHERE ($1::int = 1 OR p.is_active = 1)
        AND ($2::text IS NULL OR crm_normalize(p.full_name) LIKE '%' || crm_normalize($2::text) || '%'
          OR crm_normalize(p.email) LIKE '%' || crm_normalize($2::text) || '%'
          OR crm_normalize(p.phone) LIKE '%' || crm_normalize($2::text) || '%'
          OR crm_normalize(l.company_name) LIKE '%' || crm_normalize($2::text) || '%')
        AND ($3::text IS NULL OR i.name = $3::text)
    )
    SELECT id, full_name, job_title, email, phone, mobile, linkedin_url,
      is_primary, is_active, updated_at, company_id, lead_id, company_name,
      trade_name, industry, logo_path
    FROM combined
    ORDER BY company_name, is_primary DESC, full_name, id, source_rank
    LIMIT $4 OFFSET $5`,
    [includeInactive ? 1 : 0, query, industry, range.limit, range.offset],
  );
  return result.rows.map((row) => ({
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

  const pool = getPostgresPool();

  const activeContactsResult = await pool.query<{
    id: string;
    company_id: string;
    linkedin_url: string | null;
    email: string | null;
  }>(
    `SELECT id, company_id, linkedin_url, email FROM contacts
     WHERE is_active = 1 AND (linkedin_url IS NOT NULL OR email IS NOT NULL)`,
  );
  const activeContacts = activeContactsResult.rows;

  const urlToContactId = new Map<string, string>();
  const companyEmailToContactId = new Map<string, string>();
  for (const contact of activeContacts) {
    const urlKey = normalizeLinkedInProfileUrl(contact.linkedin_url);
    if (urlKey) urlToContactId.set(urlKey, contact.id);
    const emailKey = normalizeEmailKey(contact.email);
    if (emailKey) {
      companyEmailToContactId.set(
        `${contact.company_id}|${emailKey}`,
        contact.id,
      );
    }
  }

  const companyIds = [
    ...new Set(items.map((item) => item.companyId).filter(Boolean)),
  ];
  const activeCompanyIds = new Set<string>();
  for (
    let offset = 0;
    offset < companyIds.length;
    offset += COMPANY_QUERY_BLOCK
  ) {
    const block = companyIds.slice(offset, offset + COMPANY_QUERY_BLOCK);
    const placeholders = block.map((_, index) => `$${index + 1}`).join(",");
    const result = await pool.query<{ id: string }>(
      `SELECT id FROM companies WHERE is_active = 1 AND id IN (${placeholders})`,
      block,
    );
    for (const row of result.rows) activeCompanyIds.add(row.id);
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
      const existing = companyEmailToContactId.get(
        `${item.companyId}|${emailKey}`,
      );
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
  return withPostgresTransaction(async (client) => {
    const outcomes: ContactImportOutcome[] = [];
    for (let index = 0; index < planned.length; index += 1) {
      const outcome = planned[index];
      if (outcome.status !== "would_import") {
        outcomes.push(outcome);
        continue;
      }
      const item = items[index];
      const inserted = await client.query<{ id: string }>(
        `INSERT INTO contacts (id, company_id, full_name, job_title, email, linkedin_url, notes, is_primary)
         SELECT $1, c.id, $2, $3, $4, $5, NULL, 0
         FROM companies c WHERE c.id = $6 AND c.is_active = 1
         RETURNING id`,
        [
          randomUUID(),
          item.fullName.trim(),
          item.jobTitle || null,
          item.email || null,
          item.linkedinUrl || null,
          item.companyId,
        ],
      );
      const row = inserted.rows[0];
      if (!row) {
        outcomes.push({ rowId: item.rowId, status: "invalid_company" });
      } else {
        outcomes.push({
          rowId: item.rowId,
          status: "imported",
          contactId: row.id,
        });
      }
    }
    return outcomes;
  });
}

export const postgresContactsRepository: ContactsRepository = {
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
