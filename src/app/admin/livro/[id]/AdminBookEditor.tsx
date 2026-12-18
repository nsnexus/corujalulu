"use client";

import { useState } from "react";
import Link from "next/link";
import { brl, STATUS_LABEL } from "@/lib/format";

export interface AdminEditablePage {
  id: string;
  pageNumber: number;
  text: string;
  scene: string;
  imageUrl: string | null;
  status: string;
}

export interface AdminEditableBook {
  id: string;
  status: string;
  buyerName: string;
  buyerEmail: string;
  buyerWhatsapp: string | null;
  planId: string;
  priceCents: number;
  childName: string;
  title: string;
  synopsis: string;
  dedication: string;
  characterSheet: string;
  coverPrompt: string;
  coverUrl: string | null;
  error: string | null;
  pages: AdminEditablePage[];
}

function formatWaNumber(raw: string | null): string {
  const digits = String(raw || "").replace(/\D/g, "");
  if (!digits) return "";
  return digits.startsWith("55") ? digits : `55${digits}`;
}

export default function AdminBookEditor({ initialBook }: { initialBook: AdminEditableBook }) {
  const [title, setTitle] = useState(initialBook.title);
  const [synopsis, setSynopsis] = useState(initialBook.synopsis);
  const [dedication, setDedication] = useState(initialBook.dedication);
  const [characterSheet, setCharacterSheet] = useState(initialBook.characterSheet);
  const [coverPrompt, setCoverPrompt] = useState(initialBook.coverPrompt);
  const [coverUrl, setCoverUrl] = useState(initialBook.coverUrl);

  const [pages, setPages] = useState<AdminEditablePage[]>(initialBook.pages);
  const [savingBook, setSavingBook] = useState(false);
  const [savingPage, setSavingPage] = useState<number | null>(null);
  const [regenPage, setRegenPage] = useState<number | null>(null);
  const [copiedWa, setCopiedWa] = useState(false);
  const [notice, setNotice] = useState<{ ok: boolean; msg: string } | null>(null);

  const waDigits = formatWaNumber(initialBook.buyerWhatsapp);
  const publicUrl =
    typeof window !== "undefined" ? `${window.location.origin}/livro/${initialBook.id}` : `/livro/${initialBook.id}`;
  const waMessage = encodeURIComponent(
    `Oi ${initialBook.buyerName.split(" ")[0]}! A prévia mágica do livro "${title || initialBook.childName}" ficou pronta na Coruja Lulu: ${publicUrl}`
  );

  async function saveGeneral() {
    setSavingBook(true);
    setNotice(null);
    try {
      const res = await fetch(`/api/admin/books/${initialBook.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title,
          synopsis,
          dedication,
          character_sheet: characterSheet,
          cover_prompt: coverPrompt,
        }),
      });
      const json = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(json.error || "Falha ao salvar.");
      setNotice({ ok: true, msg: "Dados gerais da história salvos! ✓" });
    } catch (e) {
      setNotice({ ok: false, msg: (e as Error).message });
    } finally {
      setSavingBook(false);
    }
  }

  async function saveSinglePage(p: AdminEditablePage) {
    setSavingPage(p.pageNumber);
    setNotice(null);
    try {
      const res = await fetch(`/api/admin/books/${initialBook.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          pageNumber: p.pageNumber,
          text: p.text,
          scene: p.scene,
        }),
      });
      const json = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(json.error || "Falha ao salvar página.");
      setNotice({ ok: true, msg: `Página ${p.pageNumber} salva (áudio será atualizado na próxima leitura). ✓` });
    } catch (e) {
      setNotice({ ok: false, msg: (e as Error).message });
    } finally {
      setSavingPage(null);
    }
  }

  async function regenerate(pageNum: number, scene: string) {
    setRegenPage(pageNum);
    setNotice(null);
    try {
      const res = await fetch(`/api/admin/books/${initialBook.id}/regenerate`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ page: pageNum, scene }),
      });
      const json = (await res.json()) as { imageUrl?: string; error?: string };
      if (!res.ok || !json.imageUrl) throw new Error(json.error || "Falha ao regerar imagem.");

      if (pageNum === 0) {
        setCoverUrl(json.imageUrl);
        setNotice({ ok: true, msg: "Capa regerada com sucesso! ✨" });
      } else {
        setPages((prev) =>
          prev.map((item) =>
            item.pageNumber === pageNum ? { ...item, imageUrl: json.imageUrl!, status: "done" } : item
          )
        );
        setNotice({ ok: true, msg: `Imagem da página ${pageNum} regerada com sucesso! ✨` });
      }
    } catch (e) {
      setNotice({ ok: false, msg: (e as Error).message });
    } finally {
      setRegenPage(null);
    }
  }

  return (
    <div className="space-y-8">
      {/* Barra de topo */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Link href="/admin" className="btn-ghost px-4 py-2 text-sm">
            ← Voltar ao painel
          </Link>
          <span className="rounded-full bg-magic-100 px-3 py-1 text-xs font-extrabold text-magic-700">
            {STATUS_LABEL[initialBook.status] ?? initialBook.status}
          </span>
          <span className="text-sm font-bold text-ink/70">
            {initialBook.planId} · {brl(initialBook.priceCents)}
          </span>
        </div>

        <Link
          href={`/livro/${initialBook.id}`}
          target="_blank"
          className="btn-sun px-4 py-2 text-sm"
        >
          👁️ Abrir livro do cliente ↗
        </Link>
      </div>

      {/* Dados do cliente + WhatsApp visível */}
      <div className="card flex flex-wrap items-center justify-between gap-4 p-5">
        <div className="space-y-1">
          <p className="text-xs font-bold uppercase tracking-wide text-ink/45">Cliente</p>
          <p className="font-display text-lg font-extrabold text-ink">
            {initialBook.buyerName} <span className="font-normal text-ink/60">({initialBook.childName})</span>
          </p>
          <p className="text-sm text-ink/70">{initialBook.buyerEmail}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {initialBook.buyerWhatsapp ? (
            <>
              <span className="rounded-xl border border-magic-200 bg-magic-50 px-3 py-2 font-mono text-sm font-bold text-ink">
                📱 {initialBook.buyerWhatsapp}
              </span>
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard.writeText(initialBook.buyerWhatsapp!);
                  setCopiedWa(true);
                  setTimeout(() => setCopiedWa(false), 2500);
                }}
                className="rounded-xl border border-magic-200 bg-white px-3 py-2 text-xs font-bold text-ink hover:bg-magic-50"
              >
                {copiedWa ? "✓ Copiado" : "📋 Copiar nº"}
              </button>
              {waDigits && (
                <a
                  href={`https://wa.me/${waDigits}?text=${waMessage}`}
                  target="_blank"
                  rel="noreferrer"
                  className="rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-bold text-white shadow-sm hover:bg-emerald-700"
                >
                  💬 Enviar prévia no WhatsApp
                </a>
              )}
            </>
          ) : (
            <span className="text-xs text-ink/40">Sem WhatsApp informado</span>
          )}
        </div>
      </div>

      {initialBook.error && (
        <div className="rounded-2xl border border-coral-400/40 bg-coral-400/10 p-4 text-xs text-coral-500">
          <b>Último erro registrado:</b> {initialBook.error}
        </div>
      )}

      {notice && (
        <div
          className={`rounded-2xl px-4 py-3 text-sm font-bold ${
            notice.ok ? "bg-emerald-50 text-emerald-800 border border-emerald-200" : "bg-coral-400/10 text-coral-500 border border-coral-400/30"
          }`}
        >
          {notice.msg}
        </div>
      )}

      {/* Dados gerais da história */}
      <section className="card space-y-4 p-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-display text-2xl font-extrabold">📖 Textos Gerais da História</h2>
          <button
            type="button"
            onClick={saveGeneral}
            disabled={savingBook}
            className="btn-primary px-5 py-2.5 text-sm"
          >
            {savingBook ? "Salvando…" : "💾 Salvar textos gerais"}
          </button>
        </div>

        <div className="grid gap-4 md:grid-cols-2">
          <div>
            <label className="label">Título do livro</label>
            <input className="input" value={title} onChange={(e) => setTitle(e.target.value)} />
          </div>
          <div>
            <label className="label">Dedicatória</label>
            <input className="input" value={dedication} onChange={(e) => setDedication(e.target.value)} />
          </div>
        </div>

        <div>
          <label className="label">Sinopse</label>
          <textarea className="input min-h-20" value={synopsis} onChange={(e) => setSynopsis(e.target.value)} />
        </div>

        <div>
          <label className="label">Ficha visual dos personagens (usada nas imagens, em inglês)</label>
          <textarea
            className="input min-h-20 font-mono text-xs"
            value={characterSheet}
            onChange={(e) => setCharacterSheet(e.target.value)}
          />
        </div>
      </section>

      {/* Capa + Todas as páginas */}
      <section className="space-y-4">
        <h2 className="font-display text-2xl font-extrabold">🎨 Imagens & Páginas ({pages.length} págs.)</h2>

        <div className="grid gap-6 md:grid-cols-2">
          {/* Card da Capa */}
          <div className="card flex flex-col justify-between gap-4 border-2 border-amber-300/80 p-5">
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <span className="rounded-full bg-amber-100 px-3 py-1 font-display text-xs font-black text-amber-900">
                  ⭐ CAPA OFICIAL (Página 0)
                </span>
                <span className="text-xs font-bold text-ink/50">{coverUrl ? "Gerada" : "Pendente"}</span>
              </div>

              <div className="overflow-hidden rounded-2xl bg-magic-100 aspect-square">
                {coverUrl ? (
                  <img src={coverUrl} alt="Capa" className="h-full w-full object-cover" />
                ) : (
                  <div className="grid h-full place-items-center text-sm font-semibold text-ink/45">
                    Capa ainda não gerada
                  </div>
                )}
              </div>

              <div>
                <label className="label">Cena da capa (prompt em inglês)</label>
                <textarea
                  className="input min-h-20 font-mono text-xs"
                  value={coverPrompt}
                  onChange={(e) => setCoverPrompt(e.target.value)}
                />
              </div>
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={saveGeneral}
                disabled={savingBook}
                className="flex-1 rounded-xl border border-magic-200 bg-white px-3 py-2.5 text-xs font-bold text-ink hover:bg-magic-50"
              >
                💾 Salvar prompt
              </button>
              <button
                type="button"
                onClick={() => regenerate(0, coverPrompt)}
                disabled={regenPage !== null}
                className="flex-1 rounded-xl bg-magic-600 px-3 py-2.5 text-xs font-bold text-white shadow-sm hover:bg-magic-700 disabled:opacity-50"
              >
                {regenPage === 0 ? "⏳ Gerando capa…" : "🎨 Regerar capa"}
              </button>
            </div>
          </div>

          {/* Cards das Páginas */}
          {pages.map((p) => (
            <div key={p.id} className="card flex flex-col justify-between gap-4 p-5">
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <span className="rounded-full bg-magic-100 px-3 py-1 font-display text-xs font-extrabold text-magic-700">
                    Página {p.pageNumber}
                  </span>
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                      p.status === "done"
                        ? "bg-emerald-100 text-emerald-800"
                        : p.status === "failed"
                        ? "bg-coral-400/15 text-coral-500"
                        : "bg-amber-100 text-amber-800"
                    }`}
                  >
                    {p.status}
                  </span>
                </div>

                <div className="overflow-hidden rounded-2xl bg-magic-100 aspect-square">
                  {p.imageUrl ? (
                    <img src={p.imageUrl} alt={`Página ${p.pageNumber}`} className="h-full w-full object-cover" />
                  ) : (
                    <div className="grid h-full place-items-center text-sm font-semibold text-ink/45">
                      Sem imagem ainda
                    </div>
                  )}
                </div>

                <div>
                  <label className="label">Texto da página {p.pageNumber}</label>
                  <textarea
                    className="input min-h-24 text-sm"
                    value={p.text}
                    onChange={(e) =>
                      setPages((prev) =>
                        prev.map((item) => (item.id === p.id ? { ...item, text: e.target.value } : item))
                      )
                    }
                  />
                </div>

                <details className="rounded-xl bg-magic-50/70 p-2.5">
                  <summary className="cursor-pointer text-xs font-bold text-magic-700">
                    Editar prompt visual da cena (inglês)
                  </summary>
                  <textarea
                    className="input mt-2 min-h-20 font-mono text-xs"
                    value={p.scene}
                    onChange={(e) =>
                      setPages((prev) =>
                        prev.map((item) => (item.id === p.id ? { ...item, scene: e.target.value } : item))
                      )
                    }
                  />
                </details>
              </div>

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => saveSinglePage(p)}
                  disabled={savingPage === p.pageNumber}
                  className="flex-1 rounded-xl border border-magic-200 bg-white px-3 py-2.5 text-xs font-bold text-ink hover:bg-magic-50 disabled:opacity-50"
                >
                  {savingPage === p.pageNumber ? "Salvando…" : "💾 Salvar texto"}
                </button>
                <button
                  type="button"
                  onClick={() => regenerate(p.pageNumber, p.scene)}
                  disabled={regenPage !== null}
                  className="flex-1 rounded-xl bg-magic-600 px-3 py-2.5 text-xs font-bold text-white shadow-sm hover:bg-magic-700 disabled:opacity-50"
                >
                  {regenPage === p.pageNumber ? "⏳ Gerando…" : "🎨 Regerar imagem"}
                </button>
              </div>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
