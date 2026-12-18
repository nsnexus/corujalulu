import { NextResponse } from "next/server";
import { isAdmin } from "@/lib/admin-auth";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { clearBookAudioCache } from "@/lib/books";
import { isUuid } from "@/lib/format";

export const dynamic = "force-dynamic";

interface PatchBody {
  title?: string;
  synopsis?: string;
  dedication?: string;
  character_sheet?: string;
  cover_prompt?: string;
  pageNumber?: number;
  text?: string;
  scene?: string;
}

/** PATCH /api/admin/books/:id — edita dados da história ou uma página específica. */
export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!(await isAdmin())) return NextResponse.json({ error: "Não autorizado." }, { status: 401 });
  const { id } = await params;
  if (!isUuid(id)) return NextResponse.json({ error: "id inválido." }, { status: 400 });

  let body: PatchBody = {};
  try {
    body = (await req.json()) as PatchBody;
  } catch {
    return NextResponse.json({ error: "JSON inválido." }, { status: 400 });
  }

  const db = supabaseAdmin();

  if (typeof body.pageNumber === "number" && body.pageNumber >= 1) {
    const updates: Record<string, string> = {};
    if (typeof body.text === "string") updates.text = body.text.trim();
    if (typeof body.scene === "string") updates.scene = body.scene.trim();
    if (!Object.keys(updates).length) {
      return NextResponse.json({ error: "Nada para atualizar na página." }, { status: 400 });
    }
    const { error } = await db
      .from("book_pages")
      .update(updates)
      .eq("book_id", id)
      .eq("page_number", body.pageNumber);
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });

    if (updates.text) await clearBookAudioCache(id, `p-${body.pageNumber}`);
    return NextResponse.json({ ok: true });
  }

  const bookUpdates: Record<string, string | null> = {};
  if (typeof body.title === "string") bookUpdates.title = body.title.trim();
  if (typeof body.synopsis === "string") bookUpdates.synopsis = body.synopsis.trim();
  if (typeof body.dedication === "string") bookUpdates.dedication = body.dedication.trim() || null;
  if (typeof body.character_sheet === "string") bookUpdates.character_sheet = body.character_sheet.trim();
  if (typeof body.cover_prompt === "string") bookUpdates.cover_prompt = body.cover_prompt.trim();

  if (!Object.keys(bookUpdates).length) {
    return NextResponse.json({ error: "Nenhum campo informado." }, { status: 400 });
  }

  const { error } = await db.from("books").update(bookUpdates).eq("id", id);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  if (bookUpdates.title !== undefined) await clearBookAudioCache(id, "cover");
  if (bookUpdates.dedication !== undefined) await clearBookAudioCache(id, "dedication");

  return NextResponse.json({ ok: true });
}
