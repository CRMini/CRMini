import { NextRequest, NextResponse } from "next/server";
import { readJsonObject } from "@/lib/api-json";
import { hasAmbiguousClientFields } from "@/lib/repositories/client-compat";
import {
  createCompany,
  listCompanies,
  listCompanySummaries,
  listCompanyContactOptions,
  listCompanyOptions,
} from "@/lib/repositories/companies";

export const runtime = "nodejs";

export async function GET(request: NextRequest) {
  try {
    const compact = ["1", "true"].includes(
      request.nextUrl.searchParams.get("compact") || "",
    );
    if (compact) {
      const includeInactive = ["1", "true"].includes(
        request.nextUrl.searchParams.get("include_inactive") || "",
      );
      return NextResponse.json(await listCompanyOptions(includeInactive));
    }
    if (request.nextUrl.searchParams.get("view") === "references")
      return NextResponse.json(await listCompanyContactOptions());
    const search = request.nextUrl.searchParams.get("q")?.trim();
    const activeParam = request.nextUrl.searchParams.get("active");
    if (activeParam !== null && !["true", "false", "all"].includes(activeParam))
      return NextResponse.json({ error: "Filtro de atividade inválido." }, { status: 400 });
    const active = activeParam === null || activeParam === "all" ? null : activeParam === "true";
    if (request.nextUrl.searchParams.get("view") === "list")
      return NextResponse.json(await listCompanySummaries(search || null, active));
    return NextResponse.json(await listCompanies(search || null, active));
  } catch (error) {
    console.error("Failed to list companies", error);
    return NextResponse.json(
      { error: "Não foi possível carregar as empresas." },
      { status: 503 },
    );
  }
}

export async function POST(request: NextRequest) {
  const parsed = await readJsonObject(request);
  if (!parsed.ok) return parsed.response;
  if (hasAmbiguousClientFields(parsed.body))
    return NextResponse.json({ error: "Dados inválidos." }, { status: 400 });
  if (typeof parsed.body.company_name !== "string" || !parsed.body.company_name.trim())
    return NextResponse.json(
      { error: "Informe o nome da empresa." },
      { status: 400 },
    );
  try {
    return NextResponse.json(await createCompany(parsed.body), { status: 201 });
  } catch (error) {
    console.error("Failed to create company", error);
    return NextResponse.json(
      { error: "Não foi possível cadastrar a empresa." },
      { status: 500 },
    );
  }
}
