import { NextRequest, NextResponse } from "next/server";
import { readJsonObject } from "@/lib/api-json";
import { validateOpportunityFields } from "@/lib/opportunity-validation";
import {
  createOpportunity,
  listOpportunities,
} from "@/lib/repositories/opportunities";
import {
  hasAmbiguousClientFields,
  toCompanyFields,
} from "@/lib/repositories/client-compat";

export const runtime = "nodejs";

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
