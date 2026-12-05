import { NextResponse } from "next/server";
import { generateSpeech, type TTSVoice } from "@/lib/ai";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { fetchBook, fetchPages } from "@/lib/books";
import { isUuid } from "@/lib/format";

export const dynamic = "force-dynamic";

const VALID_VOICES: TTSVoice[] = ["nova", "fable", "alloy", "echo", "onyx", "shimmer"];
const MAX_CHARS = 1200;

/**
 * GET /api/books/:id/audio?page=cover|dedication|end|<n>&voice=nova
 *
 * O texto narrado SEMPRE vem do banco (nunca do navegador) e só existe
 * narração para livros pagos. Isso impede que a rota seja usada como
 * "TTS grátis" com a chave da OpenAI ou para ler páginas bloqueadas.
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
  if (page === "cover" || page === "0") {
    text = `${book.title ?? "Livro mágico"}. Uma história encantada para ${childName}.`;
  } else if (page === "dedication") {
    text = book.dedication ? `Dedicatória: ${book.dedication}` : undefined;
  } else if (page === "end") {
    text = `Fim da história. E ${childName} viveu muitas outras grandes aventuras!`;
  } else {
    const n = Number.parseInt(page, 10);
    if (Number.isFinite(n) && n > 0) {
      const pages = await fetchPages(db, id).catch(() => []);
      text = pages.find((p) => p.page_number === n)?.text ?? undefined;
    }
  }

  text = text?.trim().slice(0, MAX_CHARS);
  if (!text) return NextResponse.json({ error: "Página sem texto para narrar." }, { status: 400 });

  try {
    const audioBytes = await generateSpeech(text, voice);
    return new NextResponse(Buffer.from(audioBytes), {
      status: 200,
      headers: {
        "Content-Type": "audio/mpeg",
        // o texto de um livro pago não muda: o navegador pode guardar o áudio
        "Cache-Control": "private, max-age=604800, immutable",
      },
    });
  } catch (e) {
    console.error("[audio] erro ao gerar áudio:", (e as Error).message);
    return NextResponse.json({ error: "Narração indisponível no momento." }, { status: 502 });
  }
}
