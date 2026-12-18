"use server";

import { revalidatePath } from "next/cache";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { isAdmin } from "@/lib/admin-auth";
import { markPaid } from "@/lib/books";
import { isUuid } from "@/lib/format";

async function guard(id: string) {
  if (!(await isAdmin())) throw new Error("Sem permissão");
  if (!isUuid(id)) throw new Error("id inválido");
}

/** Libera o livro manualmente (ex.: cortesia ou Pix recebido fora do checkout). */
export async function adminMarkPaid(id: string) {
  await guard(id);
  await markPaid(id, null);
  revalidatePath("/admin");
}

/** Reprocessa: zera erros/tentativas e devolve para a fila. */
export async function adminRetry(id: string) {
  await guard(id);
  const db = supabaseAdmin();
  const { data: b } = await db.from("books").select("paid_at,title").eq("id", id).single();
  await db.from("book_pages").update({ status: "pending", attempts: 0 }).eq("book_id", id).eq("status", "failed");
  await db
    .from("books")
    .update({
      error: null,
      cover_attempts: 0,
      locked_until: null,
      status: b?.paid_at ? "paid" : b?.title ? "preview_ready" : "failed",
    })
    .eq("id", id);
  revalidatePath("/admin");
}

/** Reprocessa todos os livros com erro/falha de uma vez. */
export async function adminRetryAllFailed() {
  if (!(await isAdmin())) throw new Error("Sem permissão");
  const db = supabaseAdmin();
  const { data: rows } = await db
    .from("books")
    .select("id,paid_at,title")
    .or("status.eq.failed,error.not.is.null")
    .limit(100);

  for (const b of rows ?? []) {
    await db.from("book_pages").update({ status: "pending", attempts: 0 }).eq("book_id", b.id).eq("status", "failed");
    await db
      .from("books")
      .update({
        error: null,
        cover_attempts: 0,
        locked_until: null,
        status: b.paid_at ? "paid" : b.title ? "preview_ready" : "failed",
      })
      .eq("id", b.id);
  }
  revalidatePath("/admin");
}

/** Refaz a ilustração de uma página específica (0 = capa). */
export async function adminRedoPage(id: string, page: number) {
  await guard(id);
  const db = supabaseAdmin();
  if (page === 0) {
    await db.from("books").update({ cover_url: null, cover_attempts: 0 }).eq("id", id);
  } else {
    await db.from("book_pages").update({ status: "pending", attempts: 0, image_url: null }).eq("book_id", id).eq("page_number", page);
  }
  const { data: b } = await db.from("books").select("status").eq("id", id).single();
  if (b?.status === "ready") await db.from("books").update({ status: "generating" }).eq("id", id);
  revalidatePath("/admin");
}
