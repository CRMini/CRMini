import { NextRequest, NextResponse } from "next/server";
import { readJsonObject } from "@/lib/api-json";
import { createContact, listContactPage, listContacts } from "@/lib/repositories/contacts";
import { getUserName } from "@/lib/repositories/settings";
import { validateContactInput } from "@/lib/contact-validation";
import {
  hasAmbiguousClientFields,
  toCompanyFields,
} from "@/lib/repositories/client-compat";

export const runtime = "nodejs";

const positiveIntegerPattern = /^[1-9]\d*$/;
const allowedPageSizes = [25, 50, 100];
const maxOffset = 2_147_483_647;

export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const query = params.get("q")?.trim() || null;
  const industry = params.get("segment")?.trim() || null;
  try {
    const includeInactive = ["1", "true"].includes(params.get("include_inactive") || "");
    if (params.has("paginated")) {
      if (!["1", "true"].includes(params.get("paginated") ?? ""))
        return NextResponse.json({ error: "Paginação inválida." }, { status: 400 });
      const pageValue = params.get("page") ?? "1";
      const pageSizeValue = params.get("pageSize") ?? "25";
      const page = Number(pageValue);
      const pageSize = Number(pageSizeValue);
      if (
        !positiveIntegerPattern.test(pageValue) ||
        !positiveIntegerPattern.test(pageSizeValue) ||
        !allowedPageSizes.includes(pageSize) ||
        !Number.isSafeInteger(page) ||
        (page - 1) * pageSize > maxOffset
      )
        return NextResponse.json({ error: "Página ou tamanho inválido." }, { status: 400 });
      const rows = await listContactPage(query, industry, includeInactive, {
        limit: pageSize + 1, offset: (page - 1) * pageSize,
      });
      return NextResponse.json({
        items: rows.slice(0, pageSize), page, pageSize, hasMore: rows.length > pageSize,
      });
    }
    return NextResponse.json(
      toCompanyFields(await listContacts(query, industry, includeInactive)),
    );
  } catch (error) {
    console.error("Failed to list contacts", error);
    return NextResponse.json(
      { error: "Não foi possível carregar os contatos." },
      { status: 503 },
    );
  }
}

export async function POST(request: NextRequest) {
  const parsed = await readJsonObject(request, {
    error: "Dados inválidos.",
    shapeError: "Dados inválidos.",
  });
  if (!parsed.ok) return parsed.response;
  if (hasAmbiguousClientFields(parsed.body))
    return NextResponse.json({ error: "Dados inválidos." }, { status: 400 });
  const body = toCompanyFields(parsed.body);
  const validation = validateContactInput(body, true);
  if (validation) return NextResponse.json({ error: validation }, { status: 400 });
  try {
    const ownerName = body.owner_name === undefined ? await getUserName() : body.owner_name;
    const contact = await createContact({
      ...body,
      ...(ownerName ? { owner_name: ownerName } : {}),
    });
    if (!contact)
      return NextResponse.json({ error: body.lead_id ? "Lead não encontrado, inativo ou qualificado." : "Empresa não encontrada ou inativa." }, { status: 404 });
    return NextResponse.json(toCompanyFields(contact), { status: 201 });
  } catch (error) {
    console.error("Failed to create contact", error);
    return NextResponse.json({ error: "Não foi possível cadastrar o contato." }, { status: 500 });
  }
}
