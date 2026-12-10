import { NextRequest, NextResponse } from "next/server";
import { listLeadStatusHistory } from "@/lib/repositories/leads";

export const runtime = "nodejs";

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  try {
    const history = await listLeadStatusHistory(id);
    if (!history)
      return NextResponse.json(
        { error: "Lead não encontrado." },
        { status: 404 },
      );
    return NextResponse.json(history);
  } catch {
    return NextResponse.json(
      { error: "Não foi possível carregar o histórico do lead." },
      { status: 500 },
    );
  }
}
