import { NextRequest, NextResponse } from "next/server";
import { readJsonObject } from "@/lib/api-json";
import { createContact, listContacts } from "@/lib/repositories/contacts";
import { getUserName } from "@/lib/repositories/settings";
import { validateContactInput } from "@/lib/contact-validation";
import {
  hasAmbiguousClientFields,
  toCompanyFields,
} from "@/lib/repositories/client-compat";

export const runtime = "nodejs";

export async function GET(request: NextRequest) {
  const query = request.nextUrl.searchParams.get("q")?.trim() || null;
  const industry = request.nextUrl.searchParams.get("segment")?.trim() || null;
  try {
    const includeInactive = ["1", "true"].includes(request.nextUrl.searchParams.get("include_inactive") || "");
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
