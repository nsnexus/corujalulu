import { NextResponse } from "next/server";
import { isAdmin } from "@/lib/admin-auth";
import { regenerateBookImage } from "@/lib/books";
import { isUuid } from "@/lib/format";

export const dynamic = "force-dynamic";

/** POST /api/admin/books/:id/regenerate — regera imediatamente a capa (0) ou página (1..N). */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!(await isAdmin())) return NextResponse.json({ error: "Não autorizado." }, { status: 401 });
  const { id } = await params;
  if (!isUuid(id)) return NextResponse.json({ error: "id inválido." }, { status: 400 });

  let body: { page?: number; scene?: string } = {};
  try {
    body = (await req.json()) as { page?: number; scene?: string };
  } catch {
    return NextResponse.json({ error: "JSON inválido." }, { status: 400 });
  }

  const page = Number(body.page);
  if (!Number.isInteger(page) || page < 0) {
    return NextResponse.json({ error: "Número de página inválido." }, { status: 400 });
  }

  try {
    const imageUrl = await regenerateBookImage(id, page, body.scene);
    return NextResponse.json({ ok: true, imageUrl });
  } catch (e) {
    console.error("[admin/regenerate]", id, page, (e as Error).message);
    return NextResponse.json({ error: (e as Error).message || "Falha ao regerar imagem." }, { status: 500 });
  }
}
