import { NextResponse } from "next/server";
import { getUserName } from "@/lib/repositories/settings";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Readiness do modo web: consulta somente leitura no banco, sem devolver dados.
export async function GET() {
  if (process.env.CRM_DB_DRIVER !== "postgres") {
    return NextResponse.json({ status: "unavailable" }, { status: 503 });
  }

  try {
    await getUserName();
    return NextResponse.json({ status: "ok" });
  } catch {
    return NextResponse.json({ status: "unavailable" }, { status: 503 });
  }
}
