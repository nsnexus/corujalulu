import Link from "next/link";
import { redirect } from "next/navigation";
import Header from "@/components/Header";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { isAdmin } from "@/lib/admin-auth";
import { siteUrl } from "@/lib/env";
import { brl, STATUS_LABEL } from "@/lib/format";
import { getTheme } from "@/lib/catalog";
import { adminMarkPaid, adminRetry, adminRetryAllFailed } from "./actions";
import { adminLogout } from "./entrar/actions";

export const dynamic = "force-dynamic";
export const metadata = { title: "Painel admin", robots: { index: false } };

type Props = { searchParams: Promise<{ status?: string; q?: string }> };

function normalizeWa(raw?: string | null): string {
  const digits = String(raw || "").replace(/\D/g, "");
  if (!digits) return "";
  return digits.startsWith("55") ? digits : `55${digits}`;
}

export default async function AdminPage({ searchParams }: Props) {
  if (!(await isAdmin())) redirect("/admin/entrar");
  const { status, q } = await searchParams;
  const db = supabaseAdmin();
  const baseUrl = siteUrl();

  // indicadores (últimos 30 dias)
  const since = new Date(Date.now() - 30 * 86400000).toISOString();
  const { data: recent } = await db.from("books").select("status,price_cents,paid_at,error").gte("created_at", since);
  const all = recent ?? [];
  const paid = all.filter((b) => b.paid_at);
  const revenue = paid.reduce((s, b) => s + b.price_cents, 0);
  const conv = all.length ? Math.round((paid.length / all.length) * 100) : 0;
  const failed = all.filter((b) => b.status === "failed" || Boolean(b.error)).length;

  let query = db
    .from("books")
    .select("id,created_at,status,buyer_name,buyer_email,buyer_whatsapp,plan_id,price_cents,theme_id,title,cover_url,pages_done,pages_total,error,child")
    .order("created_at", { ascending: false })
    .limit(100);
  if (status) query = query.eq("status", status);
  if (q) {
    const cleanQ = q.replace(/[,()%]/g, "").trim();
    const digitsQ = cleanQ.replace(/\D/g, "");
    const filters = [
      `buyer_email.ilike.%${cleanQ}%`,
      `title.ilike.%${cleanQ}%`,
      `buyer_name.ilike.%${cleanQ}%`,
      `buyer_whatsapp.ilike.%${digitsQ || cleanQ}%`,
    ];
    query = query.or(filters.join(","));
  }
  const { data: books } = await query;

  const KPIS = [
    ["Prévias (30d)", String(all.length), "📝"],
    ["Vendas (30d)", String(paid.length), "🛒"],
    ["Faturamento (30d)", brl(revenue), "💰"],
    ["Conversão", `${conv}%`, "📈"],
    ["Com erro/falha", String(failed), "⚠️"],
  ];

  return (
    <>
      <Header />
      <main className="mx-auto max-w-7xl space-y-8 px-4 py-10">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="font-display text-4xl font-extrabold">Painel administrativo</h1>
          <div className="flex flex-wrap items-center gap-2">
            {failed > 0 && (
              <form action={adminRetryAllFailed}>
                <button
                  type="submit"
                  className="rounded-full bg-amber-400 px-4 py-2 text-xs font-extrabold text-ink shadow-sm transition hover:bg-amber-500"
                >
                  🔄 Reprocessar todos com erro ({failed})
                </button>
              </form>
            )}
            <form action={adminLogout}>
              <button className="btn-ghost px-4 py-2 text-sm">Sair do painel</button>
            </form>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-4 md:grid-cols-5">
          {KPIS.map(([label, value, emoji]) => (
            <div key={label} className="card p-5">
              <p className="text-sm text-ink/60">{emoji} {label}</p>
              <p className="font-display text-3xl font-extrabold text-magic-600">{value}</p>
            </div>
          ))}
        </div>

        <form className="card flex flex-wrap items-end gap-3 p-4">
          <div className="min-w-56 flex-1">
            <label className="label">Buscar (nome, e-mail, WhatsApp ou título)</label>
            <input name="q" defaultValue={q} placeholder="Ex.: maria@email.com ou 94999..." className="input" />
          </div>
          <div>
            <label className="label">Status</label>
            <select name="status" defaultValue={status ?? ""} className="input">
              <option value="">Todos</option>
              {Object.entries(STATUS_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </div>
          <button className="btn-primary px-5 py-3 text-base">Filtrar</button>
        </form>

        <div className="card overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-magic-50 font-display text-ink/70">
              <tr>
                <th className="p-3">Livro</th>
                <th className="p-3">Cliente & WhatsApp</th>
                <th className="p-3">Plano</th>
                <th className="p-3">Status</th>
                <th className="p-3">Ações</th>
              </tr>
            </thead>
            <tbody>
              {(books ?? []).map((b: any) => {
                const waDigits = normalizeWa(b.buyer_whatsapp);
                const firstName = String(b.buyer_name || "").split(" ")[0] || "olá";
                const childName = b.child?.name || "sua criança";
                const bookLink = `${baseUrl}/livro/${b.id}`;
                const waMsg = encodeURIComponent(
                  `Oi ${firstName}! A prévia mágica do livro "${b.title ?? childName}" ficou pronta na Coruja Lulu: ${bookLink}`
                );

                return (
                  <tr key={b.id} className="border-t border-magic-100 align-top">
                    <td className="p-3">
                      <div className="flex gap-3">
                        {b.cover_url ? (
                          <img src={b.cover_url} alt="" className="h-16 w-16 shrink-0 rounded-xl object-cover shadow-sm" />
                        ) : (
                          <div className="grid h-16 w-16 shrink-0 place-items-center rounded-xl bg-magic-100 text-2xl">📖</div>
                        )}
                        <div className="min-w-0">
                          <Link href={`/livro/${b.id}`} target="_blank" className="font-bold text-magic-700 hover:underline">
                            {b.title ?? `(${childName})`}
                          </Link>
                          <p className="text-xs text-ink/50">
                            {getTheme(b.theme_id)?.title ?? b.theme_id} · {new Date(b.created_at).toLocaleString("pt-BR")}
                          </p>
                          {b.error && (
                            <details className="mt-1 max-w-xs text-xs text-coral-500">
                              <summary className="cursor-pointer truncate font-semibold" title={b.error}>
                                ⚠️ {b.error}
                              </summary>
                              <p className="mt-1 whitespace-pre-wrap break-words rounded-lg bg-coral-400/10 p-2 font-mono text-[11px]">
                                {b.error}
                              </p>
                            </details>
                          )}
                        </div>
                      </div>
                    </td>

                    <td className="p-3 space-y-1">
                      <p className="font-semibold text-ink">{b.buyer_name}</p>
                      <p className="text-xs text-ink/60 select-all">{b.buyer_email}</p>
                      {b.buyer_whatsapp && (
                        <div className="flex flex-wrap items-center gap-1.5 pt-1">
                          <span className="select-all rounded-lg bg-magic-50 px-2 py-0.5 font-mono text-xs font-bold text-ink ring-1 ring-magic-200">
                            📱 {b.buyer_whatsapp}
                          </span>
                          {waDigits && (
                            <a
                              href={`https://wa.me/${waDigits}?text=${waMsg}`}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1 text-[11px] font-bold text-white shadow-sm hover:bg-emerald-700"
                            >
                              💬 Chamar
                            </a>
                          )}
                        </div>
                      )}
                    </td>

                    <td className="p-3 whitespace-nowrap">
                      <span className="text-xs text-ink/65">{b.plan_id}</span>
                      <br />
                      <b>{brl(b.price_cents)}</b>
                    </td>

                    <td className="p-3 whitespace-nowrap">
                      <span className="rounded-full bg-magic-50 px-2.5 py-1 text-xs font-bold ring-1 ring-magic-200">
                        {STATUS_LABEL[b.status] ?? b.status}
                      </span>
                      {["paid", "generating", "ready"].includes(b.status) && (
                        <p className="mt-1 text-xs text-ink/65">{b.pages_done}/{b.pages_total} págs.</p>
                      )}
                    </td>

                    <td className="p-3">
                      <div className="flex flex-col gap-1.5 min-w-40">
                        <Link
                          href={`/admin/livro/${b.id}`}
                          className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-magic-600 px-3 py-1.5 text-xs font-bold text-white shadow-sm transition hover:bg-magic-700"
                        >
                          ✏️ Editar / Ver imagens
                        </Link>

                        {["preview_ready", "awaiting_payment", "failed"].includes(b.status) && (
                          <form action={adminMarkPaid.bind(null, b.id)}>
                            <button
                              type="submit"
                              className="w-full rounded-xl bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white shadow-sm transition hover:bg-emerald-700"
                            >
                              ✅ Marcar como pago
                            </button>
                          </form>
                        )}

                        <form action={adminRetry.bind(null, b.id)}>
                          <button
                            type="submit"
                            className="w-full rounded-xl border border-magic-200 bg-white px-3 py-1.5 text-xs font-bold text-ink transition hover:bg-magic-50"
                          >
                            🔄 Reprocessar fila
                          </button>
                        </form>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {!books?.length && <p className="p-8 text-center text-ink/50">Nenhum livro encontrado.</p>}
        </div>
      </main>
    </>
  );
}
