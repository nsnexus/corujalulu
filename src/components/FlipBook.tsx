"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";

export interface ReaderPage {
  kind: "cover" | "dedication" | "page" | "end";
  image?: string | null;
  text?: string;
  title?: string;
  number?: number;
}

export type TTSVoice = "nova" | "fable" | "alloy" | "echo" | "onyx" | "shimmer";

interface FlipBookProps {
  pages: ReaderPage[];
  childName: string;
  bookId?: string;
}

type Side = "full" | "left" | "right";
interface Flip {
  from: number;
  to: number;
}
interface Size {
  pageW: number;
  pageH: number;
  spread: boolean;
}

const FLIP_MS = 850;
/** Largura a partir da qual o livro abre em duas páginas (ilustração | texto). */
const SPREAD_MIN_W = 720;

/**
 * Texto que sempre cabe na página: procura o maior tamanho de fonte (entre min e max)
 * em que o conteúdo cabe na caixa. Se nem no mínimo couber, a caixa ganha rolagem,
 * para o texto nunca ficar cortado.
 */
function FitText({
  children,
  fitKey,
  max,
  min = 12,
  className = "",
}: {
  children: ReactNode;
  fitKey: string;
  max: number;
  min?: number;
  className?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const fits = () => el.scrollHeight <= el.clientHeight + 1;
    const fit = () => {
      if (!el.clientHeight) return;
      el.style.overflowY = "hidden";
      let lo = min;
      let hi = max;
      el.style.fontSize = `${hi}px`;
      if (!fits()) {
        while (hi - lo > 0.5) {
          const mid = (lo + hi) / 2;
          el.style.fontSize = `${mid}px`;
          if (fits()) lo = mid;
          else hi = mid;
        }
        el.style.fontSize = `${lo}px`;
      }
      if (!fits()) el.style.overflowY = "auto";
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    document.fonts?.ready.then(fit).catch(() => {});
    return () => ro.disconnect();
  }, [fitKey, max, min]);

  return (
    <div ref={ref} className={`flex min-h-0 flex-1 flex-col overflow-hidden ${className}`}>
      <div className="my-auto">{children}</div>
    </div>
  );
}

/** Leitor em forma de livro: virada de página em 3D, páginas de papel, swipe, toque nas bordas, tela cheia e narração. */
export default function FlipBook({ pages, childName, bookId }: FlipBookProps) {
  const [i, setI] = useState(0);
  const [flip, setFlip] = useState<Flip | null>(null);
  const [size, setSize] = useState<Size | null>(null);
  const [reading, setReading] = useState(false);
  const [voiceMode, setVoiceMode] = useState<"ai" | "browser">("ai");
  const [aiVoice, setAiVoice] = useState<TTSVoice>("nova");
  const [loadingAudio, setLoadingAudio] = useState(false);
  const [audioErrorNotice, setAudioErrorNotice] = useState<string | null>(null);

  const wrap = useRef<HTMLDivElement>(null);
  const stageBox = useRef<HTMLDivElement>(null);
  const leafRef = useRef<HTMLDivElement>(null);
  const frontShade = useRef<HTMLDivElement>(null);
  const backShade = useRef<HTMLDivElement>(null);
  const touchX = useRef<number | null>(null);
  const swiped = useRef(false);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const blobUrlRef = useRef<string | null>(null);
  const autoNextTimeout = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Refs com a posição "de destino" para toques rápidos seguidos não se perderem entre renders
  const iRef = useRef(i);
  const flipRef = useRef<Flip | null>(flip);
  iRef.current = i;
  flipRef.current = flip;

  const p = pages[i];
  const storyTotal = pages.filter((x) => x.kind === "page").length;

  const turnTo = useCallback(
    (target: number) => {
      const cur = flipRef.current ? flipRef.current.to : iRef.current;
      const t = Math.max(0, Math.min(pages.length - 1, target));
      if (t === cur) return;
      const reduce =
        typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
      if (reduce) {
        flipRef.current = null;
        setFlip(null);
        setI(t);
        return;
      }
      const next = { from: cur, to: t };
      flipRef.current = next;
      setI(cur);
      setFlip(next);
    },
    [pages.length]
  );

  const go = useCallback(
    (d: number) => turnTo((flipRef.current ? flipRef.current.to : iRef.current) + d),
    [turnTo]
  );

  // Navegação por teclado (setas)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "ArrowRight") go(1);
      if (e.key === "ArrowLeft") go(-1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [go]);

  // Tamanho do livro: cabe na largura e na altura da tela (o texto nunca sai da página)
  useEffect(() => {
    const el = stageBox.current;
    if (!el) return;
    const measure = () => {
      const w = el.clientWidth;
      if (!w) return;
      const fs = !!document.fullscreenElement;
      const vh = window.innerHeight;
      const spread = w >= SPREAD_MIN_W && vh >= 420;
      const pad = 20; // capa dura em volta das páginas
      const reserve = fs ? 140 : 190; // barra de narração + botões
      if (spread) {
        const avail = Math.max(340, vh - reserve);
        let pageW = (w - pad) / 2;
        let pageH = Math.min(pageW * 1.12, avail, 760);
        pageW = Math.min(pageW, pageH * 0.95);
        pageH = Math.min(pageH, pageW * 1.12);
        setSize({ pageW: Math.floor(pageW), pageH: Math.floor(pageH), spread: true });
      } else {
        const pageW = w - pad;
        const avail = Math.max(440, vh - reserve);
        const pageH = Math.min(pageW * 1.6, avail);
        setSize({ pageW: Math.floor(pageW), pageH: Math.floor(pageH), spread: false });
      }
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    window.addEventListener("resize", measure);
    document.addEventListener("fullscreenchange", measure);
    return () => {
      ro.disconnect();
      window.removeEventListener("resize", measure);
      document.removeEventListener("fullscreenchange", measure);
    };
  }, []);

  // Animação da folha virando
  useLayoutEffect(() => {
    if (!flip || !size) return;
    const leaf = leafRef.current;
    if (!leaf) return;
    const forward = flip.to > flip.from;
    let a0: number;
    let a1: number;
    if (size.spread && !forward) {
      a0 = 0;
      a1 = 180;
    } else if (forward) {
      a0 = 0;
      a1 = -180;
    } else {
      a0 = -180;
      a1 = 0;
    }
    const opts: KeyframeAnimationOptions = {
      duration: FLIP_MS,
      easing: "ease-in-out",
      fill: "forwards",
    };
    const anim = leaf.animate(
      [
        { transform: `rotateY(${a0}deg)` },
        // No celular a folha some ao passar da lombada; por isso ela demora mais na primeira metade
        {
          transform: `rotateY(${a0 + (a1 - a0) * (size.spread ? 0.5 : 0.55)}deg) translateZ(30px)`,
          offset: size.spread ? 0.5 : 0.7,
        },
        { transform: `rotateY(${a1}deg)` },
      ],
      opts
    );
    // A folha escurece ao levantar e clareia ao assentar
    const lifting = forward || size.spread;
    const shadeAnims = [
      frontShade.current?.animate(
        lifting ? [{ opacity: 0 }, { opacity: 0.45 }] : [{ opacity: 0.45 }, { opacity: 0 }],
        opts
      ),
      backShade.current?.animate(
        lifting ? [{ opacity: 0.45 }, { opacity: 0 }] : [{ opacity: 0 }, { opacity: 0.45 }],
        opts
      ),
    ];
    const target = flip.to;
    anim.onfinish = () => {
      flipRef.current = null;
      setI(target);
      setFlip(null);
    };
    return () => {
      anim.onfinish = null;
      anim.cancel();
      shadeAnims.forEach((a) => a?.cancel());
    };
  }, [flip, size]);

  // Pré-carrega as ilustrações vizinhas para a virada não mostrar página vazia
  useEffect(() => {
    [i - 1, i + 1, i + 2].forEach((k) => {
      const src = pages[k]?.image;
      if (src) {
        const img = new Image();
        img.src = src;
      }
    });
  }, [i, pages]);

  // Limpeza de áudio sem disparar eventos fantasmas de erro
  const stopAllAudio = useCallback(() => {
    if (autoNextTimeout.current) {
      clearTimeout(autoNextTimeout.current);
      autoNextTimeout.current = null;
    }
    if (audioRef.current) {
      const a = audioRef.current;
      a.onplay = null;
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
    setLoadingAudio(false);
  }, []);

  // Texto a ser narrado para a página atual
  const getPageText = useCallback(
    (page: ReaderPage | undefined): string => {
      if (!page) return "";
      if (page.kind === "cover") {
        return `${page.title || "Livro mágico"}. Uma história encantada para ${childName}.`;
      }
      if (page.kind === "dedication") {
        return `Dedicatória: ${page.text || ""}`;
      }
      if (page.kind === "end") {
        return `Fim da história. E ${childName} viveu muitas outras grandes aventuras!`;
      }
      return page.text || "";
    },
    [childName]
  );

  const currentText = getPageText(p);
  const currentPageKey = p ? (p.kind === "page" ? String(p.number ?? i) : p.kind) : "";

  // Motor de Narração
  useEffect(() => {
    if (!reading) {
      stopAllAudio();
      return;
    }

    if (!currentText) return;

    let cancelled = false;
    const abort = new AbortController();

    const scheduleNext = (delayMs: number) => {
      if (cancelled) return;
      if (i < pages.length - 1) {
        autoNextTimeout.current = setTimeout(() => {
          if (!cancelled) go(1);
        }, delayMs);
      } else {
        setReading(false);
      }
    };

    const speakBrowser = (showFallbackNotice: boolean) => {
      if (cancelled) return;
      if (showFallbackNotice) {
        setAudioErrorNotice("Voz IA indisponível no momento. Usando voz do sistema.");
      }
      if (typeof window === "undefined" || !("speechSynthesis" in window)) {
        setReading(false);
        return;
      }
      const synth = window.speechSynthesis;
      synth.cancel();
      const u = new SpeechSynthesisUtterance(currentText);
      u.lang = "pt-BR";
      u.rate = 0.94;
      u.pitch = 1.03;

      const voices = synth.getVoices();
      const voice =
        voices.find((v) => v.lang.toLowerCase().startsWith("pt-br")) ??
        voices.find((v) => v.lang.startsWith("pt"));
      if (voice) u.voice = voice;

      u.onend = () => {
        if (!cancelled) scheduleNext(700);
      };
      u.onerror = () => {
        if (!cancelled) setReading(false);
      };
      synth.speak(u);
    };

    if (voiceMode === "browser") {
      stopAllAudio();
      setAudioErrorNotice(null);
      speakBrowser(false);
      return () => {
        cancelled = true;
        abort.abort();
        stopAllAudio();
      };
    }

    // --- MODO 1: Narração Humanizada com IA (Google TTS / OpenAI) ---
    stopAllAudio();
    setLoadingAudio(true);
    setAudioErrorNotice(null);

    const params = new URLSearchParams({
      page: currentPageKey,
      voice: aiVoice,
    });
    const audioUrl = `/api/books/${bookId || "local"}/audio?${params.toString()}`;

    (async () => {
      try {
        const res = await fetch(audioUrl, { signal: abort.signal });
        if (!res.ok) {
          const errBody = await res.text().catch(() => "");
          throw new Error(`HTTP ${res.status}: ${errBody.slice(0, 150)}`);
        }
        const blob = await res.blob();
        if (cancelled) return;

        const objectUrl = URL.createObjectURL(blob);
        blobUrlRef.current = objectUrl;

        const audio = audioRef.current ?? new Audio();
        audioRef.current = audio;
        audio.onplay = () => {
          if (!cancelled) setLoadingAudio(false);
        };
        audio.onended = () => {
          if (cancelled) return;
          setLoadingAudio(false);
          scheduleNext(800);
        };
        audio.onerror = () => {
          if (cancelled) return;
          setLoadingAudio(false);
          speakBrowser(true);
        };
        audio.src = objectUrl;

        await audio.play();
      } catch (err) {
        if (cancelled || (err as Error)?.name === "AbortError") return;
        setLoadingAudio(false);
        if ((err as Error)?.name === "NotAllowedError") {
          setReading(false);
          setAudioErrorNotice("Toque em Ouvir História Mágica para continuar a narração.");
          return;
        }
        console.warn("[audio] Falha no áudio IA, usando voz do navegador:", (err as Error)?.message);
        speakBrowser(true);
      }
    })();

    return () => {
      cancelled = true;
      abort.abort();
      stopAllAudio();
    };
  }, [i, reading, voiceMode, aiVoice, currentText, currentPageKey, go, pages.length, bookId, stopAllAudio]);

  const toggleReading = () => {
    if (!reading && typeof window !== "undefined" && !audioRef.current) {
      // Cria o elemento <audio> no gesto do clique para manter autoplay liberado entre páginas
      audioRef.current = new Audio();
    }
    setAudioErrorNotice(null);
    setReading((r) => !r);
  };

  const fullscreen = () => {
    const el = wrap.current;
    if (!el) return;
    if (document.fullscreenElement) {
      document.exitFullscreen();
    } else {
      el.requestFullscreen?.();
    }
  };

  // ------------------------------------------------------------------ páginas
  const textMax = size ? Math.max(17, Math.min(size.spread ? 30 : 24, size.pageW / 15)) : 20;

  const pageNumber = (page: ReaderPage) =>
    page.number ? (
      <p className="shrink-0 pt-2 text-center font-display text-sm font-bold text-magic-400">
        — {page.number} —
      </p>
    ) : null;

  const storyText = (page: ReaderPage, idx: number, max: number) => (
    <FitText fitKey={`${idx}-${max}-${size?.pageW}-${size?.pageH}`} max={max} className="text-ink/90">
      <p className="book-dropcap whitespace-pre-line font-display leading-[1.55]">{page.text}</p>
    </FitText>
  );

  /** Lado da ilustração (ou ornamento) de uma página. */
  const illustration = (page: ReaderPage, rounded: string) => {
    if ((page.kind === "cover" || page.kind === "page") && page.image) {
      return <img src={page.image} alt="" draggable={false} className={`h-full w-full object-cover ${rounded}`} />;
    }
    if (page.kind === "cover" || page.kind === "page") {
      return <div className="grid h-full place-items-center bg-magic-100 text-6xl">🎨</div>;
    }
    return (
      <div className="book-endpaper grid h-full place-items-center">
        <span className="text-7xl drop-shadow-lg md:text-8xl">{page.kind === "end" ? "🌙" : "💌"}</span>
      </div>
    );
  };

  /** Lado do texto de uma página (página de papel). */
  const textSide = (page: ReaderPage, idx: number, max: number) => {
    if (page.kind === "cover") {
      return (
        <div className="flex h-full flex-col items-center justify-center gap-3 text-center">
          <p className="font-display text-sm font-bold uppercase tracking-[0.2em] text-magic-500">
            Uma história para {childName}
          </p>
          <div className="h-px w-16 bg-magic-300" />
          <FitText fitKey={`c-${idx}-${size?.pageW}-${size?.pageH}`} max={max * 1.8} min={20} className="w-full flex-none">
            <h2 className="font-display font-extrabold leading-tight text-magic-700">{page.title}</h2>
          </FitText>
          <div className="h-px w-16 bg-magic-300" />
          <p className="text-sm text-ink/50">Toque na borda da página para virar</p>
        </div>
      );
    }
    if (page.kind === "dedication") {
      return (
        <div className="flex h-full flex-col gap-3 text-center">
          <p className="shrink-0 font-display text-xl font-bold text-magic-600">Dedicatória</p>
          <FitText fitKey={`d-${idx}-${max}-${size?.pageW}-${size?.pageH}`} max={max} className="italic text-ink/80">
            <p className="whitespace-pre-line font-display leading-relaxed">{page.text}</p>
          </FitText>
          <p className="shrink-0 text-2xl">💜</p>
        </div>
      );
    }
    if (page.kind === "end") {
      return (
        <div className="flex h-full flex-col items-center justify-center gap-2 text-center">
          <h2 className="font-display text-6xl font-extrabold text-magic-600">Fim</h2>
          <p className="font-display text-lg text-ink/70">E {childName} viveu muitas outras aventuras…</p>
          <p className="mt-2 text-3xl">✨🦉✨</p>
        </div>
      );
    }
    return (
      <div className="flex h-full flex-col">
        {storyText(page, idx, max)}
        {pageNumber(page)}
      </div>
    );
  };

  /** Uma página inteira (celular): ilustração em cima, texto embaixo. */
  const fullPage = (idx: number) => {
    const page = pages[idx];
    if (!page || !size) return null;
    if (page.kind === "cover") {
      return (
        <div className="book-cover flex h-full flex-col rounded-r-xl rounded-l-sm p-3">
          <div className="relative min-h-0 flex-1 overflow-hidden rounded-lg border-2 border-sun-300/70 shadow-inner">
            {illustration(page, "")}
          </div>
          <div className="flex shrink-0 flex-col items-center gap-1 px-2 pt-3 pb-1 text-center">
            <p className="font-display text-xs font-bold uppercase tracking-[0.2em] text-sun-300/90">
              Uma história para {childName}
            </p>
            <h2
              className="font-display font-extrabold leading-tight text-white drop-shadow"
              style={{ fontSize: Math.min(30, Math.max(20, size.pageW / 13)) }}
            >
              {page.title}
            </h2>
          </div>
        </div>
      );
    }
    // Reserva espaço para o texto caber num tamanho confortável (~16px); a ilustração fica com o resto
    let imgH = size.pageH * 0.42;
    if (page.kind === "page") {
      const textW = size.pageW - 40;
      const perLine = Math.max(10, textW / (16 * 0.5));
      const lines = Math.ceil((page.text?.length ?? 0) / perLine) + 1;
      const needed = lines * 16 * 1.55 + 64;
      imgH = Math.max(size.pageH * 0.26, Math.min(size.pageW, size.pageH * 0.55, size.pageH - needed));
    }
    return (
      <div className="book-paper relative flex h-full flex-col overflow-hidden rounded-r-xl rounded-l-sm">
        <div className="relative shrink-0 overflow-hidden" style={{ height: imgH }}>
          {illustration(page, "")}
          <div className="pointer-events-none absolute inset-x-0 bottom-0 h-6 bg-gradient-to-t from-[#fffaf0] to-transparent" />
        </div>
        <div className="flex min-h-0 flex-1 flex-col px-5 pt-3 pb-3">{textSide(page, idx, textMax)}</div>
        <div className="book-spine-left pointer-events-none absolute inset-0" />
      </div>
    );
  };

  /** Meia página do livro aberto (computador / tablet deitado). */
  const halfPage = (idx: number, side: "left" | "right") => {
    const page = pages[idx];
    if (!page) return null;
    if (side === "left") {
      return (
        <div className="book-paper relative h-full overflow-hidden rounded-l-xl rounded-r-sm">
          <div className="absolute inset-0">{illustration(page, "")}</div>
          <div className="book-spine-right pointer-events-none absolute inset-0" />
        </div>
      );
    }
    return (
      <div className="book-paper relative flex h-full flex-col overflow-hidden rounded-r-xl rounded-l-sm px-10 py-10">
        {textSide(page, idx, textMax)}
        <div className="book-spine-left pointer-events-none absolute inset-0" />
      </div>
    );
  };

  const blankBack = (
    <div className="book-paper relative h-full overflow-hidden rounded-l-xl rounded-r-sm">
      <div className="book-spine-right pointer-events-none absolute inset-0" />
    </div>
  );

  const renderSide = (idx: number, side: Side) => (side === "full" ? fullPage(idx) : halfPage(idx, side));

  // O que fica embaixo da folha que está virando
  let baseLeft = i;
  let baseRight = i;
  let leaf: { left: number; origin: "left" | "right"; front: ReactNode; back: ReactNode } | null = null;
  if (flip && size) {
    const forward = flip.to > flip.from;
    if (!size.spread) {
      baseRight = forward ? flip.to : flip.from;
      leaf = { left: 0, origin: "left", front: renderSide(forward ? flip.from : flip.to, "full"), back: blankBack };
    } else if (forward) {
      baseLeft = flip.from;
      baseRight = flip.to;
      leaf = {
        left: size.pageW,
        origin: "left",
        front: renderSide(flip.from, "right"),
        back: renderSide(flip.to, "left"),
      };
    } else {
      baseLeft = flip.to;
      baseRight = flip.from;
      leaf = {
        left: 0,
        origin: "right",
        front: renderSide(flip.from, "left"),
        back: renderSide(flip.to, "right"),
      };
    }
  }

  const onStageClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (swiped.current) {
      swiped.current = false;
      return;
    }
    const r = e.currentTarget.getBoundingClientRect();
    const x = (e.clientX - r.left) / r.width;
    if (x > 0.62) go(1);
    else if (x < 0.38) go(-1);
  };

  const hasNext = i < pages.length - 1;
  const shownIndex = flip ? flip.to : i;
  const shown = pages[shownIndex];
  const pageLabel =
    shown.kind === "page" && shown.number
      ? `Página ${shown.number} de ${storyTotal}`
      : shown.kind === "cover"
        ? "Capa"
        : shown.kind === "end"
          ? "Fim"
          : "Dedicatória";

  return (
    <div
      ref={wrap}
      className="flex flex-col gap-3 bg-cream [&:fullscreen]:justify-center [&:fullscreen]:overflow-hidden [&:fullscreen]:p-4"
    >
      {/* Barra de narração (compacta para sobrar espaço para o livro) */}
      <div className="flex flex-col gap-2 rounded-2xl border border-magic-200/70 bg-white/90 p-2.5 shadow-sm backdrop-blur sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-2">
          <button
            onClick={toggleReading}
            className={`flex flex-1 items-center justify-center gap-2 rounded-full px-4 py-2 font-display text-sm font-bold shadow-sm transition sm:flex-none ${
              reading
                ? "bg-coral-400 text-white shadow-coral-400/30 hover:bg-coral-500"
                : "bg-gradient-to-r from-magic-600 to-magic-500 text-white shadow-magic-500/20 hover:scale-[1.02]"
            }`}
          >
            {reading ? (
              <>
                <span>⏸</span> Pausar narração
              </>
            ) : (
              <>
                <span>🎧</span> Ouvir história ✨
              </>
            )}
          </button>
          <button
            onClick={fullscreen}
            className="grid h-9 w-9 shrink-0 place-items-center rounded-full border border-magic-200 bg-white text-magic-700 hover:border-magic-400"
            title="Tela cheia"
            aria-label="Tela cheia"
          >
            ⛶
          </button>
        </div>

        <div className="-mx-1 flex items-center gap-1.5 overflow-x-auto px-1 text-xs font-semibold [scrollbar-width:none]">
          <span className="shrink-0 text-ink/60">Narrador:</span>
          <button
            onClick={() => {
              setVoiceMode("ai");
              setAiVoice("nova");
            }}
            className={`shrink-0 rounded-full px-3 py-1.5 transition ${
              voiceMode === "ai" && aiVoice === "nova"
                ? "bg-magic-600 text-white shadow"
                : "border border-magic-200 bg-white text-ink/70 hover:border-magic-400"
            }`}
            title="Voz carinhosa, expressiva e acolhedora"
          >
            👩 Tia Nova
          </button>
          <button
            onClick={() => {
              setVoiceMode("ai");
              setAiVoice("fable");
            }}
            className={`shrink-0 rounded-full px-3 py-1.5 transition ${
              voiceMode === "ai" && aiVoice === "fable"
                ? "bg-magic-600 text-white shadow"
                : "border border-magic-200 bg-white text-ink/70 hover:border-magic-400"
            }`}
            title="Voz animada e teatral"
          >
            👨 Tio Fable
          </button>
          <button
            onClick={() => setVoiceMode("browser")}
            className={`shrink-0 rounded-full px-3 py-1.5 transition ${
              voiceMode === "browser"
                ? "bg-ink text-white shadow"
                : "border border-magic-100 bg-white text-ink/50 hover:border-magic-300"
            }`}
            title="Voz padrão gratuita do seu dispositivo"
          >
            🤖 Sistema
          </button>
        </div>
      </div>

      {(loadingAudio || reading || audioErrorNotice) && (
        <div className="text-center text-xs font-semibold">
          {audioErrorNotice ? (
            <span className="rounded-xl bg-sun-300/30 px-3 py-1 text-ink/80">⚠️ {audioErrorNotice}</span>
          ) : loadingAudio ? (
            <span className="animate-pulse text-magic-600">Preparando a voz…</span>
          ) : (
            <span className="text-magic-700">🎵 Narrando agora</span>
          )}
        </div>
      )}

      {/* O livro */}
      <div ref={stageBox} className="w-full overflow-hidden py-1">
        {size && (
          <div
            className="book-board relative mx-auto select-none p-2.5"
            style={{ width: (size.spread ? size.pageW * 2 : size.pageW) + 20 }}
          >
            {/* bordas das folhas empilhadas */}
            <div className="book-edges pointer-events-none absolute inset-y-3 -right-1 left-4 rounded-r-xl" />
            {size.spread && <div className="book-edges book-edges-left pointer-events-none absolute inset-y-3 -left-1 right-4 rounded-l-xl" />}

            <div
              className="relative flex cursor-pointer"
              style={{ height: size.pageH, perspective: size.spread ? 2400 : 1300 }}
              onClick={onStageClick}
              onTouchStart={(e) => {
                touchX.current = e.touches[0].clientX;
                swiped.current = false;
              }}
              onTouchEnd={(e) => {
                if (touchX.current === null) return;
                const dx = e.changedTouches[0].clientX - touchX.current;
                if (Math.abs(dx) > 45) {
                  swiped.current = true;
                  go(dx < 0 ? 1 : -1);
                }
                touchX.current = null;
              }}
              role="region"
              aria-label={`Livro: ${pageLabel}`}
              aria-live="polite"
            >
              {size.spread ? (
                <>
                  <div style={{ width: size.pageW }} className="h-full">
                    {renderSide(baseLeft, "left")}
                  </div>
                  <div style={{ width: size.pageW }} className="relative h-full">
                    {renderSide(baseRight, "right")}
                    {!flip && hasNext && <div className="book-corner pointer-events-none absolute right-0 bottom-0" />}
                  </div>
                  <div className="book-gutter pointer-events-none absolute inset-y-0 left-1/2 w-10 -translate-x-1/2" />
                </>
              ) : (
                <div style={{ width: size.pageW }} className="relative h-full">
                  {renderSide(baseRight, "full")}
                  {!flip && hasNext && <div className="book-corner pointer-events-none absolute right-0 bottom-0" />}
                </div>
              )}

              {leaf && (
                <div
                  ref={leafRef}
                  className="absolute top-0 h-full"
                  style={{
                    left: leaf.left,
                    width: size.pageW,
                    transformStyle: "preserve-3d",
                    transformOrigin: `${leaf.origin} center`,
                    transform: `rotateY(${!size.spread && flip && flip.to < flip.from ? -180 : 0}deg)`,
                    zIndex: 10,
                  }}
                >
                  <div className="absolute inset-0 [backface-visibility:hidden]">
                    {leaf.front}
                    <div ref={frontShade} className="book-leaf-shade pointer-events-none absolute inset-0 opacity-0" />
                  </div>
                  <div className="absolute inset-0 [backface-visibility:hidden] [transform:rotateY(180deg)]">
                    {leaf.back}
                    <div ref={backShade} className="book-leaf-shade pointer-events-none absolute inset-0 opacity-0" />
                  </div>
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {/* controles de navegação */}
      <div className="flex items-center justify-between gap-2">
        <button
          onClick={() => go(-1)}
          disabled={shownIndex === 0}
          className="btn-ghost px-4 disabled:opacity-40"
          aria-label="Página anterior"
        >
          ← <span className="hidden sm:inline">Página anterior</span>
          <span className="sm:hidden">Voltar</span>
        </button>

        <span className="text-center font-display text-sm font-bold text-magic-600">{pageLabel}</span>

        <button
          onClick={() => go(1)}
          disabled={shownIndex === pages.length - 1}
          className="btn-primary px-5 py-2.5 disabled:opacity-40"
          aria-label="Próxima página"
        >
          <span className="hidden sm:inline">Próxima página</span>
          <span className="sm:hidden">Virar</span> →
        </button>
      </div>

      {/* Marcadores de página */}
      <div className="flex flex-wrap justify-center gap-1.5">
        {pages.map((_, k) => (
          <button
            key={k}
            onClick={() => turnTo(k)}
            aria-label={`Ir para a página ${k + 1}`}
            className={`h-2 rounded-full transition-all ${k === shownIndex ? "w-7 bg-magic-500" : "w-2 bg-magic-200"}`}
          />
        ))}
      </div>
    </div>
  );
}
