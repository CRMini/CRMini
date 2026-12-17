import { NextRequest, NextResponse } from "next/server";
import { readJsonObject } from "@/lib/api-json";
import { isLeadStatus } from "@/lib/lead-status";
import { validateLeadCreation } from "@/lib/lead-validation";
import { createLead, listLeads } from "@/lib/repositories/leads";

export const runtime = "nodejs";

const positiveIntegerPattern = /^[1-9]\d*$/;
const allowedPageSizes = [25, 50, 100];
const maxOffset = 2_147_483_647;

function isConstraintViolation(error: unknown): boolean {
  const code = (error as { code?: string }).code ?? "";
  return (
    code.startsWith("SQLITE_CONSTRAINT") ||
    code === "23502" ||
    code === "23503" ||
    code === "23514"
  );
}

export async function GET(request: NextRequest) {
  try {
    const params = request.nextUrl.searchParams;
    const search = params.get("search")?.trim() || null;
    const statuses = params
      .getAll("status")
      .map((status) => status.trim())
      .filter(Boolean);
    if (statuses.some((status) => !isLeadStatus(status)))
      return NextResponse.json({ error: "Status inválido." }, { status: 400 });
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
        return NextResponse.json(
          { error: "Página ou tamanho inválido." },
          { status: 400 },
        );
      const rows = await listLeads(search, statuses.length ? statuses : null, {
        limit: pageSize + 1,
        offset: (page - 1) * pageSize,
      });
      return NextResponse.json({
        items: rows.slice(0, pageSize),
        page,
        pageSize,
        hasMore: rows.length > pageSize,
      });
    }
    return NextResponse.json(
      await listLeads(search, statuses.length ? statuses : null),
    );
  } catch {
    return NextResponse.json(
      { error: "Não foi possível carregar os leads." },
      { status: 400 },
    );
  }
}

export async function POST(request: NextRequest) {
  const parsed = await readJsonObject(request, {
    error: "Corpo JSON inválido.",
    shapeError: "Dados inválidos.",
  });
  if (!parsed.ok) return parsed.response;

  const error = validateLeadCreation(parsed.body);
  if (error) return NextResponse.json({ error }, { status: 400 });

  try {
    const created = await createLead(parsed.body);
    if (!created)
      return NextResponse.json(
        { error: "Não foi possível cadastrar o lead." },
        { status: 400 },
      );
    return NextResponse.json(created, { status: 201 });
  } catch (reason) {
    if (isConstraintViolation(reason))
      return NextResponse.json(
        { error: "Dados inválidos para o lead." },
        { status: 400 },
      );
    return NextResponse.json(
      { error: "Não foi possível cadastrar o lead." },
      { status: 500 },
    );
  }
}
