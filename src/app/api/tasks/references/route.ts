import { NextRequest, NextResponse } from "next/server";
import { saoPauloDayRange } from "@/lib/task-date";
import { listTaskContextOptions } from "@/lib/repositories/tasks";

export const runtime = "nodejs";

export async function GET(request: NextRequest) {
  try {
    const params = request.nextUrl.searchParams;
    if (params.getAll("date").length > 1)
      return NextResponse.json({ error: "Data inválida." }, { status: 400 });
    const date = params.get("date");
    const range = date ? saoPauloDayRange(date) : null;
    return NextResponse.json(await listTaskContextOptions(range?.start ?? null, range?.end ?? null));
  } catch {
    return NextResponse.json({ error: "Não foi possível carregar os vínculos das tarefas." }, { status: 400 });
  }
}
