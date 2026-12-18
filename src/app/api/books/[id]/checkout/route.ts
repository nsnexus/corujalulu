import { NextResponse } from "next/server";
import { startCheckout } from "@/lib/books";
import { isUuid } from "@/lib/format";

export const dynamic = "force-dynamic";

/** POST /api/books/:id/checkout — gera (ou reutiliza) a cobrança Pix no NSNexus Pay Gateway. */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!isUuid(id)) return NextResponse.json({ error: "id inválido" }, { status: 400 });

  let forceNew = false;
  try {
    const body = (await req.json()) as { forceNew?: boolean };
    forceNew = Boolean(body?.forceNew);
  } catch {
    // body opcional
  }

  try {
    return NextResponse.json(await startCheckout(id, forceNew));
  } catch (e) {
    console.error("[checkout]", (e as Error).message);
    return NextResponse.json({ error: "Não foi possível gerar o Pix. Tente novamente." }, { status: 400 });
  }
}
