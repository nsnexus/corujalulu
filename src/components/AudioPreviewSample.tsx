"use client";

import { useCallback, useEffect, useRef, useState } from "react";

const SAMPLES = {
  nova: "Era uma vez, no alto de uma montanha mágica, onde as estrelas tocavam o chão... O pequeno herói abriu seus olhinhos curiosos e descobriu que a coragem é como uma luzinha que nunca se apaga dentro da gente.",
  fable: "Atenção tripulação estelar! O capitão já ajustou as lunetas mágicas e estamos prontos para a maior decolagem da história do universo!",
} as const;

export default function AudioPreviewSample() {
  const [isPlaying, setIsPlaying] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [selectedVoice, setSelectedVoice] = useState<"nova" | "fable">("nova");
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const blobUrlRef = useRef<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const sampleText = SAMPLES[selectedVoice];

  const stopPlayback = useCallback(() => {
    abortRef.current?.abort();
    abortRef.current = null;
    if (audioRef.current) {
      const a = audioRef.current;
      a.onended = null;
      a.onerror = null;
      a.pause();
      a.removeAttribute("src");
      a.load();
    }
    if (blobUrlRef.current) {
      URL.revokeObjectURL(blobUrlRef.current);
      blobUrlRef.current = null;
    }
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      window.speechSynthesis.cancel();
    }
    setIsLoading(false);
    setIsPlaying(false);
  }, []);

  useEffect(() => stopPlayback, [stopPlayback]);

  const playBrowserFallback = (voice: "nova" | "fable") => {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) {
      setIsPlaying(false);
      return;
    }
    const synth = window.speechSynthesis;
    synth.cancel();
    const u = new SpeechSynthesisUtterance(SAMPLES[voice]);
    u.lang = "pt-BR";
    u.rate = voice === "nova" ? 0.94 : 1.0;
    u.pitch = voice === "nova" ? 1.05 : 0.96;

    const voices = synth.getVoices();
    const ptVoice =
      voices.find((v) => v.lang.toLowerCase().startsWith("pt-br")) ??
      voices.find((v) => v.lang.startsWith("pt"));
    if (ptVoice) u.voice = ptVoice;

    u.onend = () => setIsPlaying(false);
    u.onerror = () => setIsPlaying(false);
    synth.speak(u);
    setIsPlaying(true);
  };

  const togglePlay = async () => {
    if (isPlaying || isLoading) {
      stopPlayback();
      return;
    }

    const voice = selectedVoice;
    if (typeof window !== "undefined" && !audioRef.current) {
      audioRef.current = new Audio();
    }

    const controller = new AbortController();
    abortRef.current = controller;
    setIsLoading(true);

    try {
      const res = await fetch(`/api/demo-audio?voice=${voice}`, { signal: controller.signal });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const blob = await res.blob();
      if (controller.signal.aborted) return;

      const objectUrl = URL.createObjectURL(blob);
      blobUrlRef.current = objectUrl;

      const audio = audioRef.current ?? new Audio();
      audioRef.current = audio;
      audio.onended = () => {
        setIsPlaying(false);
      };
      audio.onerror = () => {
        if (!controller.signal.aborted) playBrowserFallback(voice);
      };
      audio.src = objectUrl;

      await audio.play();
      setIsLoading(false);
      setIsPlaying(true);
    } catch (err) {
      if ((err as Error)?.name === "AbortError") return;
      setIsLoading(false);
      playBrowserFallback(voice);
    }
  };

  return (
    <div className="rounded-3xl border-2 border-magic-200/80 bg-white/95 p-5 sm:p-7 shadow-xl shadow-magic-500/10 backdrop-blur-md">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-magic-100 pb-4">
        <div className="flex items-center gap-3">
          <span className="grid h-12 w-12 flex-shrink-0 place-items-center rounded-2xl bg-gradient-to-tr from-magic-600 to-magic-400 text-2xl text-white shadow-md">
            🎧
          </span>
          <div>
            <h4 className="font-display text-lg font-bold text-ink">
              Ouça uma demonstração da narração
            </h4>
            <p className="text-xs font-semibold text-magic-600">
              Voz humanizada real, acolhedora e expressiva para a hora de dormir
            </p>
          </div>
        </div>

        {/* Escolha do Tom de Voz */}
        <div className="flex items-center gap-1.5 self-start sm:self-auto rounded-full bg-magic-50 p-1 border border-magic-100">
          <button
            type="button"
            onClick={() => {
              stopPlayback();
              setSelectedVoice("nova");
            }}
            className={`rounded-full px-3 py-1.5 text-xs font-bold transition ${
              selectedVoice === "nova"
                ? "bg-magic-600 text-white shadow"
                : "text-ink/70 hover:text-magic-700"
            }`}
          >
            👩 Tia Nova (Doce)
          </button>
          <button
            type="button"
            onClick={() => {
              stopPlayback();
              setSelectedVoice("fable");
            }}
            className={`rounded-full px-3 py-1.5 text-xs font-bold transition ${
              selectedVoice === "fable"
                ? "bg-magic-600 text-white shadow"
                : "text-ink/70 hover:text-magic-700"
            }`}
          >
            👨 Tio Fable (Animado)
          </button>
        </div>
      </div>

      {/* Frase de Exemplo & Player */}
      <div className="mt-4 flex flex-col sm:flex-row items-center gap-4">
        <button
          type="button"
          onClick={togglePlay}
          className={`flex min-h-[48px] w-full sm:w-auto items-center justify-center gap-2 rounded-full px-6 py-3 font-display text-sm font-extrabold shadow-md transition-all active:scale-95 ${
            isPlaying
              ? "bg-coral-500 text-white shadow-coral-500/30 animate-pulse"
              : "bg-gradient-to-r from-sun-400 to-amber-500 text-ink shadow-sun-500/25 hover:brightness-105"
          }`}
        >
          <span>
            {isLoading ? "⏳ Carregando voz…" : isPlaying ? "⏸ Pausar Amostra" : "▶️ Ouvir História Agora"}
          </span>
        </button>

        <p className="text-sm italic text-ink/75 leading-relaxed bg-magic-50/60 p-3 rounded-2xl border border-magic-100/50 w-full">
          &ldquo;{sampleText}&rdquo;
        </p>
      </div>
    </div>
  );
}
