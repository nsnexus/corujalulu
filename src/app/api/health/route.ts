import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

/**
 * GET /api/health — confere se o site consegue falar com o banco.
 * Use num monitor de disponibilidade (UptimeRobot, GitHub Actions) para
 * ser avisado antes do cliente e para manter o projeto Supabase ativo.
 */
export async function GET() {
  const started = Date.now();
  try {
    const { error } = await supabaseAdmin().from("books").select("id", { head: true, count: "exact" }).limit(1);
    if (error) throw new Error(error.message);
    return NextResponse.json({ ok: true, db: "ok", ms: Date.now() - started }, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    const detail = (e as Error).message.slice(0, 200);
    console.error("[health]", detail);
    return NextResponse.json({ ok: false, db: "erro", detail }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
}
