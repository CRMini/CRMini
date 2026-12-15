import { NextRequest, NextResponse } from "next/server";
import { readJsonObject } from "@/lib/api-json";
import type { CreateTaskInput } from "@/lib/repositories/contracts";
import { createTask, listTasks } from "@/lib/repositories/tasks";
import { saoPauloDayRange } from "@/lib/task-date";
import { TASK_DISPLAY_STATUSES, validateTask } from "@/lib/task-validation";
import {
  hasAmbiguousClientFields,
  toCompanyFields,
} from "@/lib/repositories/client-compat";

export const runtime = "nodejs";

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
