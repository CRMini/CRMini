import { NextRequest, NextResponse } from "next/server";
import { readJsonObject } from "@/lib/api-json";
import { createOpportunityOption, listOpportunityOptions } from "@/lib/repositories/opportunities";

export const runtime = "nodejs";

export async function GET() {
  try {
    return NextResponse.json(await listOpportunityOptions());
  } catch {
    return NextResponse.json({ error: "Não foi possível carregar as opções." }, { status: 503 });
  }
}

export async function POST(request: NextRequest) {
  const parsed = await readJsonObject(request, { error: "Corpo JSON inválido.", shapeError: "Dados inválidos." });
  if (!parsed.ok) return parsed.response;
  const { type, name } = parsed.body;
  if (type !== "technology" && type !== "service_type")
    return NextResponse.json({ error: "Tipo de opção inválido." }, { status: 400 });
  const trimmed = typeof name === "string" ? name.trim() : "";
  if (!trimmed || trimmed.length > 80)
    return NextResponse.json({ error: "Informe uma opção de até 80 caracteres." }, { status: 400 });
  try {
    const created = await createOpportunityOption(type, trimmed);
    if (!created)
      return NextResponse.json({ error: "Essa opção já existe." }, { status: 409 });
    return NextResponse.json({ name: created }, { status: 201 });
  } catch {
    return NextResponse.json({ error: "Não foi possível salvar a opção." }, { status: 500 });
  }
}
