import { NextRequest, NextResponse } from "next/server";
import { readJsonObject } from "@/lib/api-json";
import type { UpdateTaskInput } from "@/lib/repositories/contracts";
import { getTask, updateTask, updateTaskStatus } from "@/lib/repositories/tasks";
import { toCompanyFields } from "@/lib/repositories/client-compat";
import { validateTaskUpdate } from "@/lib/task-validation";

export const runtime = "nodejs";

async function taskMutationFailure(id: string) {
  return (await getTask(id))
    ? NextResponse.json({ error: "Tarefa encerrada ou cancelada não pode ser alterada." }, { status: 409 })
    : NextResponse.json({ error: "Tarefa não encontrada." }, { status: 404 });
}

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  try {
    const task = await getTask(id);
    if (!task)
      return NextResponse.json(
        { error: "Tarefa não encontrada." },
        { status: 404 },
      );
    return NextResponse.json(toCompanyFields(task));
  } catch {
    return NextResponse.json(
      { error: "Não foi possível carregar a tarefa." },
      { status: 400 },
    );
  }
}

export async function PUT(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const parsed = await readJsonObject<Record<string, unknown>>(request, {
    error: "Corpo JSON inválido.",
    shapeError: "Dados inválidos.",
  });
  if (!parsed.ok) return parsed.response;

  const error = validateTaskUpdate(parsed.body);
  if (error) return NextResponse.json({ error }, { status: 400 });

  const { id } = await params;
  try {
    // O PUT substitui os campos editáveis; o contexto da tarefa não muda.
    const updated = await updateTask(id, parsed.body as UpdateTaskInput);
    if (!updated) return await taskMutationFailure(id);
    return NextResponse.json(toCompanyFields(updated));
  } catch {
    return NextResponse.json(
      { error: "Não foi possível atualizar a tarefa." },
      { status: 400 },
    );
  }
}

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const parsed = await readJsonObject<{ status?: unknown }>(request, {
    error: "Corpo JSON inválido.",
    shapeError: "Status inválido.",
  });
  if (!parsed.ok) return parsed.response;
  const body = parsed.body;
  if (body.status !== "Concluída" && body.status !== "Cancelada")
    return NextResponse.json({ error: "Status inválido." }, { status: 400 });
  const { id } = await params;
  try {
    const updated = await updateTaskStatus(id, body.status);
    if (!updated) return await taskMutationFailure(id);
    return NextResponse.json(toCompanyFields(updated));
  } catch {
    return NextResponse.json(
      { error: "Não foi possível atualizar a tarefa." },
      { status: 400 },
    );
  }
}
