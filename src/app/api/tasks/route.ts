import { NextRequest, NextResponse } from "next/server";
import { readJsonObject } from "@/lib/api-json";
import type { CreateTaskInput, TaskContext } from "@/lib/repositories/contracts";
import { createTask, listTasks } from "@/lib/repositories/tasks";
import { saoPauloDayRange } from "@/lib/task-date";
import { TASK_CONTACT_TYPES, TASK_DISPLAY_STATUSES, validateTask } from "@/lib/task-validation";
import {
  hasAmbiguousClientFields,
  toCompanyFields,
} from "@/lib/repositories/client-compat";

export const runtime = "nodejs";

const positiveIntegerPattern = /^[1-9]\d*$/;
const allowedPageSizes = [25, 50, 100];
const maxOffset = 2_147_483_647;

export async function GET(request: NextRequest) {
  try {
    const params = request.nextUrl.searchParams;
    const leadId = params.get("lead_id");
    const companyId = params.get("company_id");
    const opportunityId = params.get("opportunity_id");
    if (leadId !== null && (!leadId.trim() || params.getAll("lead_id").length > 1))
      return NextResponse.json({ error: "Lead inválido." }, { status: 400 });
    if (
      (companyId !== null && (!companyId.trim() || params.getAll("company_id").length > 1)) ||
      (opportunityId !== null && (!opportunityId.trim() || params.getAll("opportunity_id").length > 1)) ||
      [leadId, companyId, opportunityId].filter((value) => value !== null).length > 1
    )
      return NextResponse.json({ error: "Contexto inválido." }, { status: 400 });
    const day = params.get("date");
    const range = day ? saoPauloDayRange(day) : null;
    const status = params.get("status");
    if (
      status &&
      !(TASK_DISPLAY_STATUSES as readonly string[]).includes(status)
    )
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
        return NextResponse.json({ error: "Página ou tamanho inválido." }, { status: 400 });
      const contextType = params.get("context_type");
      const contextId = params.get("context_id");
      const contactType = params.get("contact_type");
      if (
        (contextType !== null && !["company", "contact", "opportunity", "lead"].includes(contextType)) ||
        (contextId !== null && (!contextId.trim() || contextType === null)) ||
        (contactType !== null && ![...TASK_CONTACT_TYPES, "email", "telefone", "compromisso"].includes(contactType)) ||
        (contextType !== null && params.getAll("context_type").length !== 1) ||
        (contextId !== null && params.getAll("context_id").length !== 1) ||
        (contactType !== null && params.getAll("contact_type").length !== 1) ||
        (contextType !== null && [leadId, companyId, opportunityId].some((id) => id !== null))
      )
        return NextResponse.json({ error: "Filtro de tarefa inválido." }, { status: 400 });
      const rows = await listTasks(
        range?.start ?? null, range?.end ?? null, status,
        leadId, companyId, opportunityId,
        {
          limit: pageSize + 1, offset: (page - 1) * pageSize,
          contextType: contextType as TaskContext["type"] | null,
          contextId, contactType,
        },
      );
      return NextResponse.json({
        items: toCompanyFields(rows.slice(0, pageSize)),
        page, pageSize, hasMore: rows.length > pageSize,
      });
    }
    return NextResponse.json(
      toCompanyFields(
        await listTasks(
          range?.start ?? null,
          range?.end ?? null,
          status,
          leadId,
          ...(opportunityId !== null
            ? [null, opportunityId]
            : companyId !== null
              ? [companyId]
              : []),
        ),
      ),
    );
  } catch {
    return NextResponse.json(
      { error: "Não foi possível carregar as tarefas." },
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
  if (hasAmbiguousClientFields(parsed.body))
    return NextResponse.json(
      { error: "Informe um contexto válido." },
      { status: 400 },
    );
  const body = toCompanyFields(parsed.body);
  const error = validateTask(body);
  if (error) return NextResponse.json({ error }, { status: 400 });
  try {
    const created = await createTask(body as CreateTaskInput);
    if (!created)
      return NextResponse.json(
        { error: "Contexto inválido ou inexistente." },
        { status: 400 },
      );
    return NextResponse.json(toCompanyFields(created), { status: 201 });
  } catch {
    return NextResponse.json(
      { error: "Não foi possível cadastrar a tarefa." },
      { status: 400 },
    );
  }
}
