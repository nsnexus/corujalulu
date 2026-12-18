"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import QRCode from "qrcode";
import FlipBook, { type ReaderPage } from "@/components/FlipBook";
import { buildBookPdf } from "@/lib/pdf-client";
import { BRAND } from "@/lib/catalog";
import { brl } from "@/lib/format";
import { trackPixel } from "@/components/MetaPixel";
import type { BookStatus, PixChargeView, StepResult } from "@/lib/types";

export interface BookView {
  id: string;
  status: BookStatus;
  title: string | null;
  synopsis: string | null;
  childName: string;
  dedication: string | null;
  coverUrl: string | null;
  coverFailed: boolean;
  planName: string;
  priceCents: number;
  pagesTotal: number;
  pagesDone: number;
  error: string | null;
  pix: PixChargeView | null;
  pages: { n: number; text: string; image: string | null; status: string }[];
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const PRE_PAY: BookStatus[] = ["preview_ready", "awaiting_payment"];
const PAID: BookStatus[] = ["paid", "generating"];

export default function BookClient({ book }: { book: BookView }) {
  const router = useRouter();

  const [live, setLive] = useState<StepResult>({
    status: book.status,
    coverUrl: book.coverUrl,
    pagesDone: book.pagesDone,
    pagesTotal: book.pagesTotal,
  });
  const [pixData, setPixData] = useState<PixChargeView | null>(book.pix);
  const [qrDataUrl, setQrDataUrl] = useState("");
  const [copiedPix, setCopiedPix] = useState(false);
  const [paying, setPaying] = useState(false);
  const [checkingPix, setCheckingPix] = useState(false);
  const [msg, setMsg] = useState("");
  const [pdfBusy, setPdfBusy] = useState(false);
  const [kick, setKick] = useState(0);
  const running = useRef(false);
  const viewedTracked = useRef(false);

  useEffect(() => {
    if (viewedTracked.current) return;
    viewedTracked.current = true;
    trackPixel("ViewContent", {
      content_name: book.title ?? book.planName,
      content_ids: [book.id],
      value: Number((book.priceCents / 100).toFixed(2)),
      currency: "BRL",
    });
  }, [book.id, book.priceCents, book.planName, book.title]);

  useEffect(() => {
    if (!PAID.includes(live.status) && live.status !== "ready") return;
    if (typeof window === "undefined") return;
    const key = `lulu-px-paid-${book.id}`;
    if (sessionStorage.getItem(key) || !pixData) return;
    sessionStorage.setItem(key, "1");
    trackPixel("Purchase", {
      content_name: book.title ?? book.planName,
      content_ids: [book.id],
      value: Number((book.priceCents / 100).toFixed(2)),
      currency: "BRL",
    });
  }, [live.status, book.id, book.priceCents, book.planName, book.title, pixData]);

  useEffect(() => {
    let active = true;
    if (!pixData?.pixCopiaECola) {
      setQrDataUrl("");
      return;
    }
    QRCode.toDataURL(pixData.pixCopiaECola, { width: 260, margin: 2 })
      .then((url) => { if (active) setQrDataUrl(url); })
      .catch(() => { if (active) setQrDataUrl(""); });
    return () => { active = false; };
  }, [pixData?.pixCopiaECola]);

  // ------------------------------------------------------------------
  // Motor: chama /step em loop enquanto houver trabalho (capa, pagamento Pix, páginas)
  // ------------------------------------------------------------------
  useEffect(() => {
    let cancelled = false;
    const needsWork = (s: StepResult) =>
      (!s.coverUrl && !book.coverFailed && [...PRE_PAY, ...PAID].includes(s.status)) ||
      PAID.includes(s.status) ||
      s.status === "awaiting_payment";

    async function loop() {
      if (running.current) return;
      running.current = true;
      let state = live;
      let payChecks = 0;
      let failures = 0;
      try {
        while (!cancelled && needsWork(state)) {
          const res = await fetch(`/api/books/${book.id}/step`, { method: "POST" });
          if (!res.ok) {
            if (++failures >= 4) { setMsg("Tivemos um probleminha. Recarregue a página para continuar."); break; }
            await sleep(4000);
            continue;
          }
          failures = 0;
          const next: StepResult = await res.json();
          const progressed = next.coverUrl !== state.coverUrl || next.pagesDone !== state.pagesDone || next.status !== state.status;
          state = next;
          setLive(next);
          if (progressed) router.refresh();
          if (next.busy) await sleep(4000);
          else if (next.status === "awaiting_payment") {
            if (++payChecks > 180) { setMsg("Ainda aguardando o Pix. Se já pagou, toque em \"Já paguei, verificar agora\"."); break; }
            await sleep(5000);
          } else if (!progressed) await sleep(2500);
          if (!next.coverUrl && next.error && PRE_PAY.includes(next.status) && !next.busy) await sleep(3000);
        }
      } finally {
        running.current = false;
      }
    }
    loop();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [book.id, kick]);

  async function pay(forceNew = false) {
    setPaying(true);
    setMsg("");
    try {
      const res = await fetch(`/api/books/${book.id}/checkout`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ forceNew }),
      });
      const json = (await res.json()) as {
        paid?: boolean;
        txid?: string;
        pixCopiaECola?: string;
        amountCents?: number;
        error?: string;
      };
      if (!res.ok) throw new Error(json.error || "Não foi possível gerar o Pix.");

      if (json.paid) {
        setPixData(null);
        setLive((s) => ({ ...s, status: "paid" }));
        setKick((k) => k + 1);
        router.refresh();
        return;
      }

      if (!json.txid || !json.pixCopiaECola) {
        throw new Error("Não foi possível obter o código Pix.");
      }

      setPixData({
        txid: json.txid,
        pixCopiaECola: json.pixCopiaECola,
        amountCents: json.amountCents ?? book.priceCents,
      });
      trackPixel("InitiateCheckout", {
        content_name: book.title ?? book.planName,
        content_ids: [book.id],
        value: Number((book.priceCents / 100).toFixed(2)),
        currency: "BRL",
      });
      setLive((s) => ({ ...s, status: "awaiting_payment" }));
      setKick((k) => k + 1);
    } catch (e) {
      setMsg((e as Error).message || "Não foi possível gerar o Pix.");
    } finally {
      setPaying(false);
    }
  }

  async function checkNow() {
    setCheckingPix(true);
    setMsg("");
    try {
      const res = await fetch(`/api/books/${book.id}/step`, { method: "POST" });
      if (!res.ok) throw new Error("Falha ao consultar pagamento.");
      const next: StepResult = await res.json();
      setLive(next);
      if (PAID.includes(next.status) || next.status === "ready") {
        setPixData(null);
        setKick((k) => k + 1);
        router.refresh();
      } else {
        setMsg("Pagamento ainda não compensado. Se acabou de pagar, aguarde alguns segundos.");
        setKick((k) => k + 1);
      }
    } catch (e) {
      setMsg((e as Error).message || "Não foi possível verificar agora.");
    } finally {
      setCheckingPix(false);
    }
  }

  async function copyPix() {
    if (!pixData?.pixCopiaECola) return;
    await navigator.clipboard.writeText(pixData.pixCopiaECola);
    setCopiedPix(true);
    setTimeout(() => setCopiedPix(false), 3000);
  }

  async function downloadPdf() {
    setPdfBusy(true);
    try {
      const blob = await buildBookPdf({
        title: book.title ?? "Meu livro",
        childName: book.childName,
        dedication: book.dedication,
        coverUrl: live.coverUrl ?? book.coverUrl,
        pages: book.pages.map((p) => ({ text: p.text, imageUrl: p.image })),
        brand: BRAND.name,
      });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = `${(book.title ?? "livro").replace(/[^\p{L}\p{N} ]/gu, "").trim().replace(/\s+/g, "-")}.pdf`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    } finally {
      setPdfBusy(false);
    }
  }

  const shareUrl = typeof window !== "undefined" ? `${window.location.origin}/livro/${book.id}` : "";
  const status = live.status;
  const cover = live.coverUrl ?? book.coverUrl;

  // ================================================================== FALHA
  if (status === "failed" || status === "draft") {
    return (
      <div className="mx-auto max-w-xl px-4 py-20 text-center">
        <div className="text-7xl">🌧️</div>
        <h1 className="mt-4 font-display text-3xl font-extrabold">Ops! A história não saiu como esperado</h1>
        <p className="mt-2 text-ink/60">Nossa equipe foi avisada. Você pode tentar criar novamente — seus dados ficaram salvos.</p>
        <Link href="/criar" className="btn-primary mt-8">Tentar de novo</Link>
      </div>
    );
  }

  // ================================================================== PRONTO
  if (status === "ready") {
    const readerPages: ReaderPage[] = [
      { kind: "cover", image: cover, title: book.title ?? "" },
      ...(book.dedication ? [{ kind: "dedication" as const, text: book.dedication }] : []),
      ...book.pages.map((p) => ({ kind: "page" as const, image: p.image, text: p.text, number: p.n })),
      { kind: "end" },
    ];
    const waText = encodeURIComponent(`📖✨ Olha que lindo o livro "${book.title}" feito especialmente para ${book.childName}! ${shareUrl}`);
    return (
      <div className="mx-auto max-w-6xl space-y-8 px-4 py-10">
        <header className="text-center">
          <p className="font-display font-bold text-magic-600">🎉 Seu livro mágico está pronto!</p>
          <h1 className="font-display text-3xl font-extrabold md:text-5xl">{book.title}</h1>
        </header>
        <FlipBook pages={readerPages} childName={book.childName} bookId={book.id} />
        <div className="card flex flex-wrap items-center justify-center gap-3 p-6">
          <button onClick={downloadPdf} disabled={pdfBusy} className="btn-primary">{pdfBusy ? "Gerando PDF…" : "⬇️ Baixar PDF"}</button>
          <a href={`https://wa.me/?text=${waText}`} target="_blank" rel="noopener" className="btn-sun">💬 Enviar no WhatsApp</a>
          <button onClick={() => { navigator.clipboard.writeText(shareUrl); setMsg("Link copiado! ✨"); }} className="btn-ghost">🔗 Copiar link</button>
          <Link href="/criar" className="btn-ghost">✨ Criar outro livro</Link>
          {msg && <p className="w-full text-center font-semibold text-magic-600">{msg}</p>}
        </div>
      </div>
    );
  }

  // ================================================================== ILUSTRANDO
  if (PAID.includes(status)) {
    const pct = Math.round((live.pagesDone / Math.max(1, live.pagesTotal)) * 100);
    return (
      <div className="mx-auto max-w-5xl space-y-8 px-4 py-10">
        <div className="card space-y-4 p-8 text-center">
          <p className="font-display text-lg font-bold text-magic-600">💜 Pagamento confirmado!</p>
          <h1 className="font-display text-3xl font-extrabold">Ilustrando o livro de {book.childName}…</h1>
          <div className="mx-auto h-4 max-w-md overflow-hidden rounded-full bg-magic-100">
            <div className="h-full rounded-full bg-gradient-to-r from-magic-500 to-sun-400 transition-all duration-700" style={{ width: `${Math.max(4, pct)}%` }} />
          </div>
          <p className="font-semibold">{live.pagesDone} de {live.pagesTotal} páginas · {pct}%</p>
          <p className="text-sm text-ink/60">
            Cada ilustração leva cerca de 30–60 segundos. Pode deixar esta página aberta — se fechar, continuamos quando você voltar.
          </p>
          {msg && <p className="font-semibold text-coral-400">{msg} <button className="underline" onClick={() => { setMsg(""); setKick((k) => k + 1); }}>Tentar agora</button></p>}
        </div>
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4">
          {cover && <img src={cover} alt="Capa" className="aspect-square w-full rounded-2xl object-cover shadow-md ring-4 ring-sun-300" />}
          {book.pages.map((p) =>
            p.image ? (
              <img key={p.n} src={p.image} alt={`Página ${p.n}`} className="aspect-square w-full animate-page-in rounded-2xl object-cover shadow-md" />
            ) : (
              <div key={p.n} className="grid aspect-square place-items-center rounded-2xl bg-magic-100 text-center text-sm font-semibold text-magic-600">
                <span><span className="block animate-twinkle text-3xl">✨</span>Página {p.n}</span>
              </div>
            )
          )}
        </div>
      </div>
    );
  }

  // ================================================================== PRÉVIA (antes do pagamento)
  return (
    <div className="mx-auto grid max-w-6xl items-start gap-10 px-4 py-10 lg:grid-cols-[1.1fr_1fr]">
      {/* capa */}
      <div className="relative overflow-hidden rounded-[2rem] bg-magic-900 shadow-2xl">
        {cover ? (
          <img src={cover} alt="Capa do livro" className="aspect-square w-full animate-page-in object-cover" />
        ) : (
          <div className="grid aspect-square place-items-center p-10 text-center text-white">
            {book.coverFailed ? (
              <p>A capa será ilustrada junto com as páginas 🎨</p>
            ) : (
              <div className="space-y-3">
                <div className="animate-float text-7xl">🎨</div>
                <p className="font-display text-xl font-bold">Pintando a capa…</p>
                <p className="text-sm text-white/60">Leva cerca de 1 minuto</p>
              </div>
            )}
          </div>
        )}
        <div className="absolute inset-x-0 top-0 bg-gradient-to-b from-black/60 to-transparent p-6 pb-16">
          <h1 className="font-display text-3xl font-extrabold text-white drop-shadow md:text-4xl">{book.title}</h1>
        </div>
      </div>

      {/* detalhes + CTA */}
      <div className="space-y-6">
        <div>
          <p className="font-display font-bold text-magic-600">✨ Prévia grátis</p>
          <h2 className="font-display text-3xl font-extrabold">A história de {book.childName} está pronta!</h2>
          <p className="mt-2 text-lg text-ink/70">{book.synopsis}</p>
        </div>

        {book.pages[0] && (
          <div className="card p-6">
            <p className="mb-2 text-sm font-bold text-magic-500">Página 1</p>
            <p className="font-display text-xl leading-relaxed">{book.pages[0].text}</p>
          </div>
        )}

        <div className="grid grid-cols-5 gap-2">
          {Array.from({ length: Math.min(10, book.pagesTotal - 1) }).map((_, k) => (
            <div key={k} className="grid aspect-[3/4] place-items-center rounded-xl bg-gradient-to-br from-magic-200 to-magic-100 text-xl blur-[1px]">🔒</div>
          ))}
        </div>
        <p className="text-sm text-ink/60">+ {book.pagesTotal - 1} páginas ilustradas esperando para ganhar vida.</p>

        <div className="card space-y-4 p-6">
          <div className="flex items-end justify-between">
            <span className="font-display text-lg font-bold">{book.planName}</span>
            <span className="font-display text-3xl font-extrabold text-magic-600">{brl(book.priceCents)}</span>
          </div>

          {pixData ? (
            <div className="space-y-4 rounded-2xl border-2 border-emerald-200 bg-emerald-50/60 p-4 text-center">
              <div className="space-y-1">
                <p className="font-display text-lg font-extrabold text-emerald-800">
                  Pague com Pix para liberar agora
                </p>
                <p className="text-xs text-emerald-700">
                  Escaneie o QR Code ou copie o código Pix abaixo. A liberação é automática!
                </p>
              </div>

              {qrDataUrl ? (
                <div className="mx-auto inline-block rounded-2xl bg-white p-3 shadow-sm ring-1 ring-emerald-200">
                  <img src={qrDataUrl} alt="QR Code Pix" className="h-52 w-52" />
                </div>
              ) : (
                <div className="mx-auto grid h-52 w-52 place-items-center rounded-2xl bg-white text-xs text-ink/50">
                  Gerando QR Code…
                </div>
              )}

              <div className="space-y-2 text-left">
                <label className="block text-xs font-bold uppercase tracking-wide text-emerald-800">
                  Pix Copia e Cola
                </label>
                <textarea
                  readOnly
                  rows={3}
                  value={pixData.pixCopiaECola}
                  onClick={(e) => e.currentTarget.select()}
                  className="w-full rounded-xl border border-emerald-200 bg-white p-2.5 font-mono text-xs text-ink/80 focus:outline-none"
                />
                <button type="button" onClick={copyPix} className="btn-sun w-full">
                  {copiedPix ? "✓ Código Pix copiado!" : "📋 Copiar código Pix"}
                </button>
              </div>

              <div className="flex items-center justify-center gap-2 text-xs font-semibold text-emerald-800">
                <span className="inline-block h-2 w-2 animate-ping rounded-full bg-emerald-500" />
                <span>Aguardando confirmação automática do Pix…</span>
              </div>

              <div className="flex flex-wrap items-center justify-center gap-4 pt-1 text-xs">
                <button
                  type="button"
                  onClick={checkNow}
                  disabled={checkingPix}
                  className="font-bold text-magic-700 underline disabled:opacity-50"
                >
                  {checkingPix ? "Verificando…" : "✓ Já paguei, verificar agora"}
                </button>
                <button
                  type="button"
                  onClick={() => pay(true)}
                  disabled={paying}
                  className="text-ink/50 underline hover:text-ink/80"
                >
                  {paying ? "Gerando…" : "Gerar novo QR Code"}
                </button>
              </div>
            </div>
          ) : (
            <>
              <button onClick={() => pay(false)} disabled={paying} className="btn-sun w-full">
                {paying ? "Gerando Pix…" : "🔓 Pagar com Pix e liberar livro"}
              </button>
              <p className="text-center text-xs text-ink/50">
                Pix instantâneo via Efí Bank · Liberação automática em segundos
              </p>
            </>
          )}

          {msg && <p className="text-center text-sm font-semibold text-coral-400">{msg}</p>}
        </div>
        <p className="text-center text-sm text-ink/50">🔗 Guarde este link: ele é o endereço do seu livro.</p>
      </div>
    </div>
  );
}
