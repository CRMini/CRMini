import { NextRequest, NextResponse } from "next/server";
import { readJsonObject } from "@/lib/api-json";
import { validateOpportunityFields } from "@/lib/opportunity-validation";
import {
  createOpportunity,
  listOpportunities,
  listOpportunitySummaries,
} from "@/lib/repositories/opportunities";
import {
  hasAmbiguousClientFields,
  toCompanyFields,
} from "@/lib/repositories/client-compat";

export const runtime = "nodejs";

const positiveIntegerPattern = /^[1-9]\d*$/;
const allowedPageSizes = [25, 50, 100];
const maxOffset = 2_147_483_647;

function validate(body: Record<string, unknown>) {
  if (
    typeof body.name !== "string" ||
    !body.name.trim() ||
    typeof body.company_id !== "string" ||
    typeof body.contact_id !== "string"
  )
    return "Informe nome, empresa e contato.";
  return validateOpportunityFields(body);
}

export async function GET(request: NextRequest) {
  try {
    const { searchParams } = request.nextUrl;
    const companyId = searchParams.get("company_id");
    const companyCamelId = searchParams.get("companyId");
    const legacyClientId = searchParams.get("client_id");
    const legacyClientCamelId = searchParams.get("clientId");
    const suppliedIds = [companyId, companyCamelId, legacyClientId, legacyClientCamelId]
      .filter((value): value is string => value !== null);
    if (new Set(suppliedIds).size > 1)
      return NextResponse.json(
        { error: "Filtro de empresa inválido." },
        { status: 400 },
      );
    if (searchParams.get("paginated") !== null) {
      if (!["1", "true"].includes(searchParams.get("paginated") || ""))
        return NextResponse.json({ error: "Paginação inválida." }, { status: 400 });
      const pageValue = searchParams.get("page") ?? "1";
      const pageSizeValue = searchParams.get("pageSize") ?? "25";
      const sort = searchParams.get("sort") ?? "asc";
      const page = Number(pageValue);
      const pageSize = Number(pageSizeValue);
      if (!positiveIntegerPattern.test(pageValue) ||
          !positiveIntegerPattern.test(pageSizeValue) ||
          !allowedPageSizes.includes(pageSize) ||
          !Number.isSafeInteger(page) ||
          (page - 1) * pageSize > maxOffset ||
          !["asc", "desc"].includes(sort))
        return NextResponse.json({ error: "Página, tamanho ou ordenação inválidos." }, { status: 400 });
      const rows = await listOpportunitySummaries(
        searchParams.get("q")?.trim() || null,
        suppliedIds[0] ?? null,
        searchParams.get("status") || null,
        { limit: pageSize + 1, offset: (page - 1) * pageSize, sort: sort as "asc" | "desc" },
      );
      return NextResponse.json({
        items: rows.slice(0, pageSize),
        page,
        pageSize,
        hasMore: rows.length > pageSize,
      });
    }
    return NextResponse.json(
      toCompanyFields(
        await listOpportunities(
          searchParams.get("q")?.trim() || null,
          suppliedIds[0] ?? null,
          searchParams.get("status") || null,
        ),
      ),
    );
  } catch {
    return NextResponse.json(
      { error: "Não foi possível carregar as oportunidades." },
      { status: 503 },
    );
  }
}

export async function POST(request: NextRequest) {
  const parsed = await readJsonObject<Record<string, unknown>>(request, {
    error: "Corpo JSON inválido.",
    shapeError: "Dados inválidos.",
  });
  if (!parsed.ok) return parsed.response;
  if (hasAmbiguousClientFields(parsed.body))
    return NextResponse.json(
      { error: "Informe nome, empresa e contato." },
      { status: 400 },
    );
  const body = toCompanyFields(parsed.body);
  const error = validate(body);
  if (error) return NextResponse.json({ error }, { status: 400 });
  try {
    const created = await createOpportunity(body);
    if (!created)
      return NextResponse.json(
        { error: "Empresa ativa ou contato válido não encontrado." },
        { status: 400 },
      );
    return NextResponse.json(toCompanyFields(created), { status: 201 });
  } catch {
    return NextResponse.json(
      { error: "Não foi possível cadastrar a oportunidade." },
      { status: 400 },
    );
  }
}
