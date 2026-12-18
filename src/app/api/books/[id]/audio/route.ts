import { NextResponse } from "next/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { generateSpeech, type TTSVoice } from "@/lib/ai";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { fetchBook, fetchPages } from "@/lib/books";
import { isUuid } from "@/lib/format";

export const dynamic = "force-dynamic";

const AUDIO_BUCKET = "book-audio";
const VALID_VOICES: TTSVoice[] = ["nova", "fable", "alloy", "echo", "onyx", "shimmer"];
const MAX_CHARS = 1200;

/**
 * GET /api/books/:id/audio?page=cover|dedication|end|<n>&voice=nova
 *
 * O texto narrado SEMPRE vem do banco (nunca do navegador) e só existe
 * narração para livros pagos. O MP3 gerado fica em cache no Supabase Storage
 * (`book-audio`) para não gerar custo repetido quando o livro é relido ou compartilhado.
 */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { searchParams } = new URL(req.url);
  const voiceParam = searchParams.get("voice") as TTSVoice;
  const voice: TTSVoice = VALID_VOICES.includes(voiceParam) ? voiceParam : "nova";
  return narrate(id, searchParams.get("page") ?? "", voice);
}

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  let body: { voice?: string; page?: string | number } = {};
  try {
    body = await req.json();
  } catch {
    // corpo vazio
  }
  const voice: TTSVoice = VALID_VOICES.includes(body.voice as TTSVoice) ? (body.voice as TTSVoice) : "nova";
  return narrate(id, String(body.page ?? ""), voice);
}

async function readCachedAudio(db: SupabaseClient, path: string): Promise<Uint8Array | null> {
  try {
    const { data, error } = await db.storage.from(AUDIO_BUCKET).download(path);
    if (error || !data) return null;
    return new Uint8Array(await data.arrayBuffer());
  } catch {
    return null;
  }
}

async function saveCachedAudio(db: SupabaseClient, path: string, bytes: Uint8Array): Promise<void> {
  try {
    const { error } = await db.storage
      .from(AUDIO_BUCKET)
      .upload(path, bytes, { contentType: "audio/mpeg", upsert: true });

    if (error && /not found|does not exist/i.test(error.message)) {
      await db.storage.createBucket(AUDIO_BUCKET, {
        public: false,
        fileSizeLimit: 5242880,
        allowedMimeTypes: ["audio/mpeg"],
      });
      await db.storage.from(AUDIO_BUCKET).upload(path, bytes, { contentType: "audio/mpeg", upsert: true });
    }
  } catch (e) {
    console.warn("[audio] cache upload falhou:", (e as Error).message);
  }
}

async function narrate(id: string, page: string, voice: TTSVoice) {
  if (!isUuid(id)) return NextResponse.json({ error: "Livro inválido." }, { status: 400 });

  const db = supabaseAdmin();
  const book = await fetchBook(db, id).catch(() => null);
  if (!book) return NextResponse.json({ error: "Livro não encontrado." }, { status: 404 });
  if (!book.paid_at) {
    return NextResponse.json({ error: "A narração fica disponível depois que o livro é liberado." }, { status: 403 });
  }

  const childName = book.child?.name ?? "você";
  let text: string | undefined;
  let pageKey: string | undefined;

  if (page === "cover" || page === "0") {
    pageKey = "cover";
    text = `${book.title ?? "Livro mágico"}. Uma história encantada para ${childName}.`;
  } else if (page === "dedication") {
    pageKey = "dedication";
    text = book.dedication ? `Dedicatória: ${book.dedication}` : undefined;
  } else if (page === "end") {
    pageKey = "end";
    text = `Fim da história. E ${childName} viveu muitas outras grandes aventuras!`;
  } else {
    const n = Number.parseInt(page, 10);
    if (Number.isFinite(n) && n > 0) {
      pageKey = `p-${n}`;
      const pages = await fetchPages(db, id).catch(() => []);
      text = pages.find((p) => p.page_number === n)?.text ?? undefined;
    }
  }

  text = text?.trim().slice(0, MAX_CHARS);
  if (!text || !pageKey) return NextResponse.json({ error: "Página sem texto para narrar." }, { status: 400 });

  const cachePath = `${id}/${voice}/${pageKey}.mp3`;
  const cached = await readCachedAudio(db, cachePath);
  if (cached) {
    return new NextResponse(Buffer.from(cached), {
      status: 200,
      headers: {
        "Content-Type": "audio/mpeg",
        "Cache-Control": "private, max-age=604800, immutable",
        "X-Audio-Cache": "HIT",
      },
    });
  }

  try {
    const audioBytes = await generateSpeech(text, voice);
    await saveCachedAudio(db, cachePath, audioBytes);

    return new NextResponse(Buffer.from(audioBytes), {
      status: 200,
      headers: {
        "Content-Type": "audio/mpeg",
        "Cache-Control": "private, max-age=604800, immutable",
        "X-Audio-Cache": "MISS",
      },
    });
  } catch (e) {
    console.error("[audio] erro ao gerar áudio:", (e as Error).message);
    return NextResponse.json({ error: "Narração indisponível no momento." }, { status: 502 });
  }
}
