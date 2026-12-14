import { NextRequest, NextResponse } from "next/server";
import { readJsonObject } from "@/lib/api-json";
import { hasAmbiguousClientFields } from "@/lib/repositories/client-compat";
import {
  deactivateCompany,
  getCompany,
  updateCompany,
} from "@/lib/repositories/companies";

export const runtime = "nodejs";

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  try {
    const result = await getCompany(id);
    if (!result.found)
      return NextResponse.json({ error: "Empresa não encontrada." }, { status: 404 });
    return NextResponse.json(result.company);
  } catch {
    return NextResponse.json(
      { error: "Erro ao consultar empresa." },
      { status: 503 },
    );
  }
}

export async function PUT(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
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
    const result = await updateCompany(id, parsed.body);
    if (!result)
      return NextResponse.json({ error: "Empresa não encontrada." }, { status: 404 });
    return NextResponse.json(result);
  } catch (error) {
    console.error("Failed to update company", error);
    return NextResponse.json(
      { error: "Não foi possível atualizar a empresa." },
      { status: 500 },
    );
  }
}

export async function DELETE(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  try {
    const result = await deactivateCompany(id);
    if (!result.found)
      return NextResponse.json({ error: "Empresa não encontrada." }, { status: 404 });
    return new NextResponse(null, { status: 204 });
  } catch {
    return NextResponse.json(
      { error: "Não foi possível remover ou desativar a empresa." },
      { status: 500 },
    );
  }
}
