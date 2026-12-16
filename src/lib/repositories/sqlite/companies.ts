import { randomUUID } from "node:crypto";
import { getDb } from "@/lib/db";
import type { CompaniesRepository, CompanyContactOption, CompanySummary, CompanySummaryRange } from "../contracts";

const contactColumns = `
  'id', p.id, 'company_id', p.company_id, 'full_name', p.full_name,
  'job_title', p.job_title, 'email', p.email, 'phone', p.phone,
  'mobile', p.mobile, 'birthday', p.birthday, 'linkedin_url', p.linkedin_url,
  'notes', p.notes, 'is_primary', p.is_primary, 'is_active', p.is_active,
  'created_at', p.created_at, 'updated_at', p.updated_at`;

interface CompanyRow extends Record<string, any> {
  is_active: number;
  contacts: string;
}

function mapCompanyRow(row: CompanyRow): Record<string, any> {
  const contacts = JSON.parse(row.contacts || "[]") as Record<string, any>[];
  return {
    ...row,
    is_active: Boolean(row.is_active),
    contacts: contacts.map((contact) => ({
      ...contact,
      is_primary: Boolean(contact.is_primary),
      is_active: Boolean(contact.is_active),
    })),
  };
}

export async function listCompanies(
  search: string | null,
  active: boolean | null = null,
): Promise<Record<string, any>[]> {
  const rows = getDb()
    .prepare(
      `SELECT c.*,
        (SELECT MAX(e.occurred_at) FROM events e
         WHERE e.company_id = c.id AND e.is_active = 1
           AND e.event_type IN ('reuniao', 'ligacao', 'email', 'mensagem')) AS last_contact_at,
        COALESCE(json_group_array(json_object(${contactColumns}))
        FILTER (WHERE p.id IS NOT NULL), '[]') AS contacts
      FROM companies c LEFT JOIN contacts p ON p.company_id = c.id AND p.is_active = 1
      WHERE (@active IS NULL OR c.is_active = @active)
        AND (@search IS NULL OR normalize(c.company_name) LIKE '%' || normalize(@search) || '%'
        OR normalize(p.full_name) LIKE '%' || normalize(@search) || '%')
      GROUP BY c.id ORDER BY c.created_at DESC`,
    )
     .all({ search, active: active === null ? null : Number(active) }) as CompanyRow[];
  return rows.map(mapCompanyRow);
}

export async function listCompanySummaries(
  search: string | null,
  active: boolean | null = null,
  range?: CompanySummaryRange,
): Promise<CompanySummary[]> {
  const rows = getDb().prepare(
    `SELECT c.id, c.company_name, c.trade_name, c.industry, c.phone, c.email,
       c.logo_path, c.is_active,
       (SELECT MAX(e.occurred_at) FROM events e
        WHERE e.company_id = c.id AND e.is_active = 1
          AND e.event_type IN ('reuniao', 'ligacao', 'email', 'mensagem')) AS last_contact_at,
       p.full_name AS contact_name, p.email AS contact_email
     FROM companies c
     LEFT JOIN contacts p ON p.id = (
       SELECT id FROM contacts
       WHERE company_id = c.id AND is_active = 1
       ORDER BY is_primary DESC, created_at ASC, id ASC LIMIT 1
     )
     WHERE (@active IS NULL OR c.is_active = @active)
       AND (@search IS NULL OR normalize(c.company_name) LIKE '%' || normalize(@search) || '%'
         OR EXISTS (SELECT 1 FROM contacts s WHERE s.company_id = c.id AND s.is_active = 1
           AND normalize(s.full_name) LIKE '%' || normalize(@search) || '%'))
     ORDER BY c.created_at DESC, c.id DESC
     ${range ? "LIMIT @limit OFFSET @offset" : ""}`,
  ).all({
    search,
    active: active === null ? null : Number(active),
    ...(range ? { limit: range.limit, offset: range.offset } : {}),
  }) as Array<Omit<CompanySummary, "is_active"> & { is_active: number }>;
  return rows.map((row) => ({ ...row, is_active: Boolean(row.is_active) }));
}

export async function listCompanyContactOptions(): Promise<CompanyContactOption[]> {
  const rows = getDb()
    .prepare(
      `SELECT c.id, c.company_name, c.is_active,
         COALESCE(json_group_array(json_object('id', p.id, 'full_name', p.full_name))
           FILTER (WHERE p.id IS NOT NULL), '[]') AS contacts
       FROM companies c
       LEFT JOIN contacts p ON p.company_id = c.id AND p.is_active = 1
       GROUP BY c.id
       ORDER BY c.company_name, c.id`,
    )
    .all() as Array<Omit<CompanyContactOption, "is_active" | "contacts"> & { is_active: number; contacts: string }>;
  return rows.map((row) => ({
    ...row,
    is_active: Boolean(row.is_active),
    contacts: JSON.parse(row.contacts) as CompanyContactOption["contacts"],
  }));
}

export async function listCompanyOptions(
  includeInactive = false,
): Promise<
  Array<{
    id: string;
    company_name: string;
    trade_name: string | null;
    is_active: boolean;
  }>
> {
  const rows = getDb()
    .prepare(
      `SELECT id, company_name, trade_name, is_active FROM companies
       ${includeInactive ? "" : "WHERE is_active = 1"} ORDER BY company_name`,
    )
    .all() as Array<{
    id: string;
    company_name: string;
    trade_name: string | null;
    is_active: number;
  }>;
  return rows.map((row) => ({ ...row, is_active: Boolean(row.is_active) }));
}

export async function createCompany(
  body: Record<string, any>,
): Promise<Record<string, any>> {
  const db = getDb();
  const insertCompany = db.prepare(
    `INSERT INTO companies (id, company_name, trade_name, tax_id, industry, website, phone, email,
      postal_code, street, street_number, complement, neighborhood, city, state, country, description, notes, logo_path)
     VALUES (@id, @company_name, @trade_name, @tax_id, @industry, @website, @phone, @email,
      @postal_code, @street, @street_number, @complement, @neighborhood, @city, @state, @country, @description, @notes, @logo_path)
     RETURNING *`,
  );
  const insertContact = db.prepare(
    `INSERT INTO contacts (id, company_id, full_name, job_title, email, phone, mobile, birthday, linkedin_url, notes, is_primary)
     VALUES (@id, @company_id, @full_name, @job_title, @email, @phone, @mobile, @birthday, @linkedin_url, @notes, @is_primary)`,
  );
  const run = db.transaction((input: Record<string, any>) => {
    const company = insertCompany.get({
      id: randomUUID(),
      company_name: input.company_name.trim(),
      trade_name: input.trade_name,
      tax_id: input.tax_id,
      industry: input.industry,
      website: input.website,
      phone: input.phone,
      email: input.email,
      postal_code: input.postal_code,
      street: input.street,
      street_number: input.street_number,
      complement: input.complement,
      neighborhood: input.neighborhood ?? null,
      city: input.city,
      state: input.state,
      country: input.country || "Brasil",
      description: input.description ?? null,
      notes: input.notes,
      logo_path: input.logo_path,
    }) as Record<string, any>;
    for (const contact of input.contacts || []) {
      if (!contact.full_name?.trim()) continue;
      insertContact.run({
        id: randomUUID(),
        company_id: company.id,
        full_name: contact.full_name.trim(),
        job_title: contact.job_title,
        email: contact.email,
        phone: contact.phone,
        mobile: contact.mobile,
        birthday: contact.birthday || null,
        linkedin_url: contact.linkedin_url,
        notes: contact.notes,
        is_primary: contact.is_primary ? 1 : 0,
      });
    }
    return company;
  });
  const company = run(body) as Record<string, any>;
  return { ...company, is_active: Boolean(company.is_active) };
}

export async function getCompany(
  id: string,
): Promise<{ company: Record<string, any> | undefined; found: boolean }> {
  const row = getDb()
    .prepare(
      `SELECT c.*, COALESCE(json_group_array(json_object(${contactColumns}))
        FILTER (WHERE p.id IS NOT NULL), '[]') AS contacts
      FROM companies c LEFT JOIN contacts p ON p.company_id = c.id AND p.is_active = 1
      WHERE c.id = @id GROUP BY c.id`,
    )
    .get({ id }) as CompanyRow | undefined;
  return { company: row ? mapCompanyRow(row) : undefined, found: Boolean(row) };
}

export async function updateCompany(
  id: string,
  body: Record<string, any>,
): Promise<Record<string, any> | null> {
  const db = getDb();
  const updateStmt = db.prepare(
    `UPDATE companies SET company_name=@company_name, trade_name=@trade_name, tax_id=@tax_id,
     industry=@industry, website=@website, phone=@phone, email=@email, postal_code=@postal_code,
      street=@street, street_number=@street_number, complement=@complement,
      neighborhood=CASE WHEN @neighborhood_present = 1 THEN @neighborhood ELSE neighborhood END, city=@city, state=@state,
      country=@country, description=CASE WHEN @description_present = 1 THEN @description ELSE description END, notes=@notes, logo_path=@logo_path,
     updated_at=strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
     WHERE id=@id RETURNING *`,
  );
  const insertContact = db.prepare(
    `INSERT INTO contacts (id, company_id, full_name, job_title, email, phone, mobile, birthday, linkedin_url, notes, is_primary)
     VALUES (@id, @company_id, @full_name, @job_title, @email, @phone, @mobile, @birthday, @linkedin_url, @notes, @is_primary)`,
  );
  const updateContact = db.prepare(
    `UPDATE contacts SET full_name=@full_name, job_title=@job_title, email=@email, phone=@phone,
     mobile=@mobile, birthday=@birthday, linkedin_url=@linkedin_url, notes=@notes, is_primary=@is_primary,
     updated_at=strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
     WHERE id=@id AND company_id=@company_id`,
  );
  const deactivateContact = db.prepare("UPDATE contacts SET is_active = 0, updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = @id AND company_id = @company_id");
  const listExistingContacts = db.prepare(
    "SELECT id, full_name, is_active FROM contacts WHERE company_id = @company_id",
  );
  const run = db.transaction((input: Record<string, any>) => {
    const existing = listExistingContacts.all({ company_id: id }) as {
      id: string;
      full_name: string;
      is_active: number;
    }[];
    const existingIds = new Set(existing.map((contact) => contact.id));
    const contacts = (input.contacts || []).filter((contact: any) =>
      contact.full_name?.trim(),
    );
    for (const contact of contacts) {
      if (contact.id && !existingIds.has(contact.id))
        throw new Error("Contato não pertence à empresa informada.");
    }
    const keptIds = new Set(
      contacts
        .map((contact: any) => contact.id)
        .filter((contactId: string | undefined): contactId is string =>
          Boolean(contactId),
        ),
    );
    const removed = existing.filter((contact) => contact.is_active === 1 && !keptIds.has(contact.id));
    const updated = updateStmt.get({
      id,
      company_name: input.company_name.trim(),
      trade_name: input.trade_name,
      tax_id: input.tax_id,
      industry: input.industry,
      website: input.website,
      phone: input.phone,
      email: input.email,
      postal_code: input.postal_code,
      street: input.street,
      street_number: input.street_number,
      complement: input.complement,
      neighborhood: input.neighborhood ?? null,
      neighborhood_present: Number(Object.hasOwn(input, "neighborhood")),
      city: input.city,
      state: input.state,
      country: input.country || "Brasil",
      description: input.description ?? null,
      description_present: Number(Object.hasOwn(input, "description")),
      notes: input.notes,
      logo_path: input.logo_path,
    }) as Record<string, any> | undefined;
    if (!updated) return null;
    for (const contact of contacts) {
      const values = {
        full_name: contact.full_name.trim(),
        job_title: contact.job_title,
        email: contact.email,
        phone: contact.phone,
        mobile: contact.mobile,
        birthday: contact.birthday || null,
        linkedin_url: contact.linkedin_url,
        notes: contact.notes,
        is_primary: contact.is_primary ? 1 : 0,
      };
      if (contact.id) {
        updateContact.run({ ...values, id: contact.id, company_id: id });
      } else {
        insertContact.run({ ...values, id: randomUUID(), company_id: id });
      }
    }
    for (const contact of removed) {
      deactivateContact.run({ id: contact.id, company_id: id });
    }
    return updated;
  });
  const updated = run(body) as Record<string, any> | null;
  return updated ? { ...updated, is_active: Boolean(updated.is_active) } : null;
}

export async function deactivateCompany(
  id: string,
): Promise<{ found: boolean; row: unknown }> {
  const db = getDb();
  const row = db
    .prepare(
      `UPDATE companies SET is_active = 0, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
       WHERE id = @id RETURNING id`,
    )
    .get({ id });
  return { found: Boolean(row), row };
}

export const sqliteCompaniesRepository: CompaniesRepository = {
  listCompanies,
  listCompanySummaries,
  listCompanyContactOptions,
  listCompanyOptions,
  createCompany,
  getCompany,
  updateCompany,
  deactivateCompany,
};
