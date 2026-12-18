import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { buildImagePrompt, describePhoto, generateImageSafe, generateStory, type RefImage } from "@/lib/ai";
import { createPixCharge, getPixChargeStatus } from "@/lib/nsnexus-pay";
import { sendBookReadyEmail, sendPaymentConfirmedEmail, sendPreviewReadyEmail } from "@/lib/email";
import { getPlan } from "@/lib/catalog";
import { paymentsDisabled } from "@/lib/env";
import type { BookInput, BookRow, PageRow, PixChargeView, StepResult } from "@/lib/types";

const IMAGES = "book-images";
const PHOTOS = "child-photos";
const MAX_ATTEMPTS = 3;

export async function fetchBook(db: SupabaseClient, id: string): Promise<BookRow | null> {
  const { data } = await db.from("books").select("*").eq("id", id).maybeSingle();
  return (data as BookRow) ?? null;
}

export async function fetchPages(db: SupabaseClient, id: string): Promise<PageRow[]> {
  const { data } = await db.from("book_pages").select("*").eq("book_id", id).order("page_number");
  return (data as PageRow[]) ?? [];
}

const summary = (b: BookRow, extra: Partial<StepResult> = {}): StepResult => ({
  status: b.status,
  coverUrl: b.cover_url,
  pagesDone: b.pages_done,
  pagesTotal: b.pages_total,
  error: b.error,
  ...extra,
});

// =====================================================================
// CRIAÇÃO: grava o pedido, analisa a foto e escreve a história
// =====================================================================
export async function createBook(
  input: BookInput,
  photo: { bytes: Uint8Array; mime: string } | null,
  userId: string | null
): Promise<string> {
  const db = supabaseAdmin();
  const plan = getPlan(input.planId)!;

  // limite anti-abuso: 5 prévias não pagas por e-mail em 24h
  const since = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
  const { count, error: countError } = await db
    .from("books")
    .select("id", { count: "exact", head: true })
    .eq("buyer_email", input.buyer.email.toLowerCase())
    .is("paid_at", null)
    .gte("created_at", since);
  if (countError) throw new Error(`DB: ${countError.message}`);
  if ((count ?? 0) >= 5) throw new Error("LIMIT: Limite de prévias atingido. Tente novamente amanhã.");

  const { data: row, error } = await db
    .from("books")
    .insert({
      status: "draft",
      user_id: userId,
      buyer_name: input.buyer.name,
      buyer_email: input.buyer.email.toLowerCase(),
      buyer_whatsapp: input.buyer.whatsapp || null,
      plan_id: plan.id,
      price_cents: plan.priceCents, // preço SEMPRE vem do servidor
      pages_total: plan.pages,
      child: input.child,
      companions: input.companions,
      theme_id: input.themeId,
      custom_idea: input.customIdea || null,
      value_id: input.valueId,
      style_id: input.styleId,
      dedication: input.dedication || null,
    })
    .select("id")
    .single();
  if (error || !row) throw new Error(`DB: ${error?.message ?? "insert sem retorno"}`);
  const id = row.id as string;

  try {
    let appearance: string | undefined;
    if (photo && input.photoConsent) {
      const ext = photo.mime === "image/png" ? "png" : photo.mime === "image/webp" ? "webp" : "jpg";
      const path = `${id}/foto.${ext}`;
      const up = await db.storage.from(PHOTOS).upload(path, photo.bytes, { contentType: photo.mime, upsert: true });
      if (up.error) throw new Error(`Upload da foto: ${up.error.message}`);
      await db.from("books").update({ photo_path: path }).eq("id", id);
      appearance = await describePhoto(photo.bytes, photo.mime).catch(() => undefined);
    }

    const story = await generateStory(input, plan.pages, appearance);

    await db.from("book_pages").insert(
      story.pages.map((p, i) => ({ book_id: id, page_number: i + 1, text: p.text.trim(), scene: p.scene.trim() }))
    );
    await db
      .from("books")
      .update({
        status: "preview_ready",
        title: story.title.trim(),
        synopsis: story.synopsis.trim(),
        character_sheet: story.character_sheet.trim(),
        cover_prompt: story.cover_scene.trim(),
        pages_total: story.pages.length,
        child: { ...input.child, appearanceFromPhoto: appearance },
      })
      .eq("id", id);
    return id;
  } catch (e) {
    await db.from("books").update({ status: "failed", error: (e as Error).message.slice(0, 500) }).eq("id", id);
    throw e;
  }
}

// =====================================================================
// PAGAMENTO (NSNexus Pay Gateway — Efí Pix)
// =====================================================================
export interface GatewayPaymentProof {
  txid: string;
  amount: number;
  raw?: unknown;
}

export interface CheckoutResult {
  paid: boolean;
  txid?: string;
  pixCopiaECola?: string;
  amountCents?: number;
}

const PIX_REUSE_WINDOW_MS = 25 * 60 * 1000;

export async function getPendingPixForBook(
  db: SupabaseClient,
  bookId: string,
  expectedAmountCents: number
): Promise<PixChargeView | null> {
  const { data } = await db
    .from("payments")
    .select("provider_id, amount_cents, created_at, raw")
    .eq("book_id", bookId)
    .eq("provider", "nsnexus_gateway")
    .eq("status", "pending")
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (!data) return null;
  if (data.amount_cents !== expectedAmountCents) return null;
  if (Date.now() - new Date(data.created_at).getTime() > PIX_REUSE_WINDOW_MS) return null;

  const raw = (data.raw ?? {}) as { pixCopiaECola?: unknown };
  const pixCopiaECola = typeof raw.pixCopiaECola === "string" ? raw.pixCopiaECola : "";
  if (!pixCopiaECola || !data.provider_id) return null;

  return {
    txid: String(data.provider_id),
    pixCopiaECola,
    amountCents: data.amount_cents,
  };
}

export async function startCheckout(id: string, forceNew = false): Promise<CheckoutResult> {
  const db = supabaseAdmin();
  const book = await fetchBook(db, id);
  if (!book) throw new Error("Livro não encontrado.");
  if (["paid", "generating", "ready"].includes(book.status)) {
    return { paid: true, txid: book.mp_payment_id ?? undefined };
  }
  if (!["preview_ready", "awaiting_payment"].includes(book.status)) {
    throw new Error("Livro ainda não está pronto para pagamento.");
  }

  if (paymentsDisabled()) {
    await markPaid(id, null);
    return { paid: true };
  }

  if (!forceNew) {
    const existing = await getPendingPixForBook(db, id, book.price_cents);
    if (existing) {
      const current = await getPixChargeStatus(existing.txid).catch(() => null);
      if (current?.status === "PAID") {
        await markPaid(id, {
          txid: current.txid,
          amount: Number(current.paidAmount ?? current.amount),
          raw: current,
        });
        return { paid: true, txid: current.txid };
      }
      if (book.status !== "awaiting_payment" || book.mp_preference_id !== existing.txid) {
        await db.from("books").update({ status: "awaiting_payment", mp_preference_id: existing.txid }).eq("id", id);
      }
      return { paid: false, ...existing };
    }
  }

  const charge = await createPixCharge(book);
  await db.from("payments").upsert(
    {
      book_id: id,
      provider: "nsnexus_gateway",
      provider_id: charge.txid,
      status: "pending",
      amount_cents: book.price_cents,
      method: "pix",
      raw: charge,
    },
    { onConflict: "provider_id" }
  );
  await db.from("books").update({ status: "awaiting_payment", mp_preference_id: charge.txid }).eq("id", id);

  return {
    paid: false,
    txid: charge.txid,
    pixCopiaECola: charge.pixCopiaECola,
    amountCents: book.price_cents,
  };
}

export async function markPaid(bookId: string, payment: GatewayPaymentProof | null): Promise<boolean> {
  const db = supabaseAdmin();
  const book = await fetchBook(db, bookId);
  if (!book) return false;

  if (payment) {
    // confere o valor pago contra o preço registrado
    if (Math.round(payment.amount * 100) < book.price_cents) {
      console.error("[pagamento] valor divergente", bookId, payment.amount);
      return false;
    }
    await db.from("payments").upsert(
      {
        book_id: bookId,
        provider: "nsnexus_gateway",
        provider_id: payment.txid,
        status: "approved",
        amount_cents: Math.round(payment.amount * 100),
        method: "pix",
        raw: payment.raw ?? payment,
      },
      { onConflict: "provider_id" }
    );
  }

  if (["paid", "generating", "ready"].includes(book.status)) return true;

  const { data: transitioned } = await db
    .from("books")
    .update({
      status: "paid",
      paid_at: new Date().toISOString(),
      mp_payment_id: payment ? payment.txid : "manual",
      error: null,
    })
    .eq("id", bookId)
    .in("status", ["draft", "preview_ready", "awaiting_payment", "failed"])
    .select("*")
    .maybeSingle();

  if (transitioned) {
    await sendPaymentConfirmedEmail(transitioned as BookRow).catch((e) =>
      console.error("[email/payment]", (e as Error).message)
    );
  }
  return true;
}

async function syncPayment(book: BookRow) {
  if (paymentsDisabled() || !book.mp_preference_id) return;
  const charge = await getPixChargeStatus(book.mp_preference_id).catch(() => null);
  if (charge?.status === "PAID") {
    await markPaid(book.id, {
      txid: charge.txid,
      amount: Number(charge.paidAmount ?? charge.amount),
      raw: charge,
    });
  }
}

// =====================================================================
// GERAÇÃO INCREMENTAL — cada chamada gera 1 imagem (capa ou página).
// O navegador chama em loop; se fechar a aba, continua de onde parou.
// =====================================================================
async function download(db: SupabaseClient, bucket: string, path: string): Promise<RefImage | null> {
  const { data } = await db.storage.from(bucket).download(path);
  if (!data) return null;
  return { bytes: new Uint8Array(await data.arrayBuffer()), mime: data.type || "image/jpeg", filename: path.split("/").pop()! };
}

async function uploadImage(db: SupabaseClient, path: string, bytes: Uint8Array): Promise<string> {
  const { error } = await db.storage.from(IMAGES).upload(path, bytes, { contentType: "image/jpeg", upsert: true });
  if (error) throw new Error(`Upload imagem: ${error.message}`);
  const { data } = db.storage.from(IMAGES).getPublicUrl(path);
  return `${data.publicUrl}?v=${Date.now()}`;
}

async function generateCover(db: SupabaseClient, book: BookRow) {
  const refs: RefImage[] = [];
  if (book.photo_path) {
    const photo = await download(db, PHOTOS, book.photo_path);
    if (photo) refs.push(photo);
  }
  const prompt = buildImagePrompt({
    styleId: book.style_id,
    characterSheet: book.character_sheet ?? "",
    scene: book.cover_prompt ?? "",
    cover: true,
  });
  const bytes = await generateImageSafe(prompt, refs);
  const url = await uploadImage(db, `${book.id}/capa.jpg`, bytes);
  const { data: updated } = await db
    .from("books")
    .update({ cover_url: url, error: null })
    .eq("id", book.id)
    .is("cover_url", null)
    .select("*")
    .maybeSingle();

  if (!updated) {
    await db.from("books").update({ cover_url: url, error: null }).eq("id", book.id);
  } else if (updated.status === "preview_ready") {
    await sendPreviewReadyEmail(updated as BookRow).catch((e) =>
      console.error("[email/preview]", (e as Error).message)
    );
  }
}

async function generatePage(db: SupabaseClient, book: BookRow, page: PageRow) {
  const refs: RefImage[] = [];
  const cover = await download(db, IMAGES, `${book.id}/capa.jpg`);
  if (cover) refs.push(cover);
  if (book.photo_path) {
    const photo = await download(db, PHOTOS, book.photo_path);
    if (photo) refs.push(photo);
  }
  const prompt = buildImagePrompt({
    styleId: book.style_id,
    characterSheet: book.character_sheet ?? "",
    scene: page.scene,
  });
  const bytes = await generateImageSafe(prompt, refs);
  const n = String(page.page_number).padStart(2, "0");
  const url = await uploadImage(db, `${book.id}/pagina-${n}.jpg`, bytes);
  await db.from("book_pages").update({ image_url: url, status: "done" }).eq("id", page.id);
}

/** Remove o cache de áudio MP3 de uma página (quando o admin edita o texto). */
export async function clearBookAudioCache(bookId: string, pageKey: string) {
  const db = supabaseAdmin();
  const voices = ["nova", "fable", "alloy", "echo", "onyx", "shimmer"];
  const paths = voices.map((v) => `${bookId}/${v}/${pageKey}.mp3`);
  await db.storage.from("book-audio").remove(paths).catch(() => null);
}

/** Regera imediatamente a capa (page = 0) ou uma página (page >= 1) e devolve a URL nova. */
export async function regenerateBookImage(id: string, page: number, sceneOverride?: string): Promise<string> {
  const db = supabaseAdmin();
  let book = await fetchBook(db, id);
  if (!book) throw new Error("Livro não encontrado.");

  if (page === 0) {
    if (sceneOverride !== undefined) {
      await db.from("books").update({ cover_prompt: sceneOverride.trim() }).eq("id", id);
      book = (await fetchBook(db, id))!;
    }
    await generateCover(db, book);
    await db.from("books").update({ cover_attempts: 0, error: null }).eq("id", id);
    const refreshed = await fetchBook(db, id);
    if (!refreshed?.cover_url) throw new Error("Não foi possível obter a URL da capa.");
    return refreshed.cover_url;
  }

  const { data: row } = await db
    .from("book_pages")
    .select("*")
    .eq("book_id", id)
    .eq("page_number", page)
    .maybeSingle();
  if (!row) throw new Error(`Página ${page} não encontrada.`);

  let pageRow = row as PageRow;
  if (sceneOverride !== undefined) {
    await db.from("book_pages").update({ scene: sceneOverride.trim() }).eq("id", pageRow.id);
    pageRow = { ...pageRow, scene: sceneOverride.trim() };
  }

  await generatePage(db, book, pageRow);
  await db.from("book_pages").update({ attempts: 0 }).eq("id", pageRow.id);
  await db.from("books").update({ pages_done: await countDone(db, id), error: null }).eq("id", id);

  const { data: updatedPage } = await db
    .from("book_pages")
    .select("image_url")
    .eq("id", pageRow.id)
    .single();
  if (!updatedPage?.image_url) throw new Error("Não foi possível obter a URL da página.");
  return updatedPage.image_url as string;
}

async function finalize(db: SupabaseClient, book: BookRow) {
  // LGPD: apaga a foto da criança assim que o livro fica pronto
  if (book.photo_path) await db.storage.from(PHOTOS).remove([book.photo_path]);
  const { data: finalized } = await db
    .from("books")
    .update({ status: "ready", ready_at: new Date().toISOString(), photo_path: null })
    .eq("id", book.id)
    .neq("status", "ready")
    .select("*")
    .maybeSingle();

  if (finalized) {
    await sendBookReadyEmail(finalized as BookRow).catch((e) =>
      console.error("[email/ready]", (e as Error).message)
    );
  }
}

async function countDone(db: SupabaseClient, id: string) {
  const { count } = await db
    .from("book_pages")
    .select("id", { count: "exact", head: true })
    .eq("book_id", id)
    .eq("status", "done");
  return count ?? 0;
}

export async function runStep(id: string): Promise<StepResult> {
  const db = supabaseAdmin();
  let book = await fetchBook(db, id);
  if (!book) throw new Error("NOT_FOUND");

  if (book.status === "awaiting_payment") {
    await syncPayment(book);
    book = (await fetchBook(db, id))!;
  }

  const prePay = ["preview_ready", "awaiting_payment"].includes(book.status);
  const paid = ["paid", "generating"].includes(book.status);

  let task: "cover" | "page" | null = null;
  if (!book.cover_url && (prePay || paid) && book.cover_attempts < MAX_ATTEMPTS) task = "cover";
  else if (paid) task = "page";
  if (!task) return summary(book);

  const { data: locked } = await db.rpc("acquire_book_lock", { p_id: id, p_seconds: 150 });
  if (!locked) return summary(book, { busy: true });

  try {
    if (task === "cover") {
      try {
        await generateCover(db, book);
      } catch (e) {
        const attempts = book.cover_attempts + 1;
        await db
          .from("books")
          .update({ cover_attempts: attempts, error: (e as Error).message.slice(0, 500) })
          .eq("id", id);
        throw e;
      }
    } else {
      if (book.status === "paid") await db.from("books").update({ status: "generating" }).eq("id", id);

      const { data: next } = await db
        .from("book_pages")
        .select("*")
        .eq("book_id", id)
        .eq("status", "pending")
        .order("page_number")
        .limit(1)
        .maybeSingle();

      if (!next) {
        await finalize(db, book);
      } else {
        const page = next as PageRow;
        try {
          await generatePage(db, book, page);
        } catch (e) {
          const attempts = page.attempts + 1;
          await db
            .from("book_pages")
            .update({ attempts, status: attempts >= MAX_ATTEMPTS ? "failed" : "pending" })
            .eq("id", page.id);
          await db.from("books").update({ error: (e as Error).message.slice(0, 500) }).eq("id", id);
          throw e;
        }
        await db.from("books").update({ pages_done: await countDone(db, id) }).eq("id", id);
      }
    }
  } catch (e) {
    console.error("[step]", id, (e as Error).message);
  } finally {
    await db.rpc("release_book_lock", { p_id: id });
  }

  return summary((await fetchBook(db, id))!);
}
