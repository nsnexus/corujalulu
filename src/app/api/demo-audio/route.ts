import { NextResponse } from "next/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { generateSpeech } from "@/lib/ai";
import { supabaseAdmin } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

const AUDIO_BUCKET = "book-audio";

const DEMO_SCRIPTS = {
  nova: "Era uma vez, no alto de uma montanha mágica, onde as estrelas tocavam o chão... O pequeno herói abriu seus olhinhos curiosos e descobriu que a coragem é como uma luzinha que nunca se apaga dentro da gente.",
  fable: "Atenção tripulação estelar! O capitão já ajustou as lunetas mágicas e estamos prontos para a maior decolagem da história do universo!",
} as const;

type DemoVoice = keyof typeof DEMO_SCRIPTS;

async function readDemo(db: SupabaseClient, voice: DemoVoice): Promise<Uint8Array | null> {
  try {
    const { data, error } = await db.storage.from(AUDIO_BUCKET).download(`demo/${voice}.mp3`);
    if (error || !data) return null;
    return new Uint8Array(await data.arrayBuffer());
  } catch {
    return null;
  }
}

async function saveDemo(db: SupabaseClient, voice: DemoVoice, bytes: Uint8Array): Promise<void> {
  try {
    const path = `demo/${voice}.mp3`;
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
    console.warn("[demo-audio] falha ao salvar cache:", (e as Error).message);
  }
}

/**
 * GET /api/demo-audio?voice=nova|fable
 * Retorna a narração real de demonstração (Chirp 3: HD) e mantém cache permanente no Supabase.
 */
export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const voice: DemoVoice = searchParams.get("voice") === "fable" ? "fable" : "nova";
  const db = supabaseAdmin();

  const cached = await readDemo(db, voice);
  if (cached) {
    return new NextResponse(Buffer.from(cached), {
      status: 200,
      headers: {
        "Content-Type": "audio/mpeg",
        "Cache-Control": "public, max-age=31536000, immutable",
      },
    });
  }

  try {
    const bytes = await generateSpeech(DEMO_SCRIPTS[voice], voice);
    await saveDemo(db, voice, bytes);
    return new NextResponse(Buffer.from(bytes), {
      status: 200,
      headers: {
        "Content-Type": "audio/mpeg",
        "Cache-Control": "public, max-age=31536000, immutable",
      },
    });
  } catch (e) {
    console.error("[demo-audio]", (e as Error).message);
    return NextResponse.json({ error: "Demo indisponível." }, { status: 503 });
  }
}
