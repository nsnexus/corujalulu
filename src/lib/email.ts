import "server-only";
import { BRAND } from "@/lib/catalog";
import { siteUrl } from "@/lib/env";
import { brl } from "@/lib/format";
import type { BookRow } from "@/lib/types";

const RESEND_URL = "https://api.resend.com/emails";

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function fromAddress(): string | null {
  const raw = (process.env.RESEND_FROM_EMAIL || "").trim();
  if (!raw) return null;
  return raw.includes("<") ? raw : `${BRAND.name} <${raw}>`;
}

async function sendResendEmail(params: { to: string; subject: string; html: string; text: string }): Promise<boolean> {
  const apiKey = (process.env.RESEND_API_KEY || "").trim();
  const from = fromAddress();
  if (!apiKey || !from) return false;

  const res = await fetch(RESEND_URL, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      from,
      to: [params.to],
      subject: params.subject,
      html: params.html,
      text: params.text,
    }),
  });

  if (!res.ok) {
    const body = await res.text().catch(() => "");
    console.error("[email/resend] falha", res.status, body.slice(0, 300));
    return false;
  }
  return true;
}

function emailShell(contentHtml: string): string {
  const base = siteUrl();
  return `<!DOCTYPE html>
<html lang="pt-BR">
<head><meta charset="utf-8" /><meta name="viewport" content="width=device-width,initial-scale=1" /></head>
<body style="margin:0;padding:24px 12px;background:#faf6ff;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#1f1635;">
  <div style="max-width:560px;margin:0 auto;background:#ffffff;border-radius:24px;overflow:hidden;border:1px solid #ede4ff;box-shadow:0 8px 30px rgba(84,41,158,0.08);">
    <div style="background:linear-gradient(135deg,#211147,#5b21b6);padding:24px 28px;text-align:center;color:#ffffff;">
      <div style="font-size:28px;line-height:1;">🦉</div>
      <div style="margin-top:6px;font-size:20px;font-weight:800;letter-spacing:-0.02em;">${escapeHtml(BRAND.name)}</div>
    </div>
    <div style="padding:28px;">
      ${contentHtml}
    </div>
    <div style="padding:16px 28px;background:#faf6ff;border-top:1px solid #f0e9ff;text-align:center;font-size:12px;color:#6e6288;">
      Você pode acessar todos os seus livros a qualquer hora em
      <a href="${base}/minha-estante" style="color:#6d28d9;font-weight:600;text-decoration:underline;">Minha Estante</a>.
    </div>
  </div>
</body>
</html>`;
}

/** E-mail enviado uma única vez quando a capa da prévia grátis fica pronta. */
export async function sendPreviewReadyEmail(book: BookRow): Promise<boolean> {
  const base = siteUrl();
  const bookUrl = `${base}/livro/${book.id}`;
  const buyerName = escapeHtml(book.buyer_name.split(" ")[0] || book.buyer_name);
  const childName = escapeHtml(book.child?.name || "sua criança");
  const title = escapeHtml(book.title || `O livro mágico de ${book.child?.name || "você"}`);
  const coverHtml = book.cover_url
    ? `<div style="margin:0 0 20px;text-align:center;"><img src="${escapeHtml(book.cover_url)}" alt="${title}" style="width:220px;height:220px;object-fit:cover;border-radius:18px;box-shadow:0 8px 20px rgba(31,22,53,0.16);" /></div>`
    : "";

  const html = emailShell(`
    <p style="margin:0 0 10px;font-size:15px;font-weight:700;color:#6d28d9;">✨ Sua prévia grátis ficou pronta!</p>
    <h1 style="margin:0 0 16px;font-size:24px;line-height:1.25;color:#1f1635;">${title}</h1>
    ${coverHtml}
    <p style="margin:0 0 16px;font-size:15px;line-height:1.6;color:#4a3f63;">
      Olá, ${buyerName}! Preparamos a capa oficial e o início da história personalizada de ${childName}. Toque no botão abaixo para ver a prévia e liberar o livro completo (${book.pages_total} páginas + narração + PDF):
    </p>
    <div style="text-align:center;margin:24px 0;">
      <a href="${bookUrl}" style="display:inline-block;background:#f59e0b;color:#1f1635;font-weight:800;font-size:16px;text-decoration:none;padding:14px 26px;border-radius:999px;">
        👁️ Ver Minha Prévia Grátis
      </a>
    </div>
    <p style="margin:0;font-size:12px;color:#6e6288;word-break:break-all;">Link direto: <a href="${bookUrl}" style="color:#6d28d9;">${bookUrl}</a></p>
  `);

  const text =
    `Olá, ${book.buyer_name}! A prévia grátis de "${book.title || "Meu livro"}" para ${book.child?.name || "sua criança"} está pronta.\n\n` +
    `Veja a capa e libere o livro completo aqui:\n${bookUrl}\n`;

  return sendResendEmail({
    to: book.buyer_email,
    subject: `✨ A prévia do livro de ${book.child?.name || "sua criança"} ficou pronta!`,
    html,
    text,
  });
}

/** E-mail enviado uma única vez quando o pagamento Pix é confirmado. */
export async function sendPaymentConfirmedEmail(book: BookRow): Promise<boolean> {
  const base = siteUrl();
  const bookUrl = `${base}/livro/${book.id}`;
  const buyerName = escapeHtml(book.buyer_name.split(" ")[0] || book.buyer_name);
  const childName = escapeHtml(book.child?.name || "sua criança");
  const title = escapeHtml(book.title || `A história de ${book.child?.name || "você"}`);

  const html = emailShell(`
    <p style="margin:0 0 12px;font-size:15px;font-weight:700;color:#059669;">✓ Pagamento confirmado!</p>
    <h1 style="margin:0 0 12px;font-size:24px;line-height:1.25;color:#1f1635;">Olá, ${buyerName}! Estamos ilustrando o livro de ${childName} ✨</h1>
    <p style="margin:0 0 16px;font-size:15px;line-height:1.6;color:#4a3f63;">
      Recebemos seu Pix de <b>${escapeHtml(brl(book.price_cents))}</b> para o livro <b>“${title}”</b> (${book.pages_total} páginas).
    </p>
    <p style="margin:0 0 22px;font-size:15px;line-height:1.6;color:#4a3f63;">
      Nossa equipe mágica de IA já está pintando cada página. Você pode acompanhar ao vivo pelo botão abaixo (e, se fechar a página, enviaremos outro e-mail assim que estiver 100% pronto!):
    </p>
    <div style="text-align:center;margin:24px 0;">
      <a href="${bookUrl}" style="display:inline-block;background:#f59e0b;color:#1f1635;font-weight:800;font-size:16px;text-decoration:none;padding:14px 26px;border-radius:999px;">
        🎨 Acompanhar Meu Livro
      </a>
    </div>
    <p style="margin:0;font-size:12px;color:#6e6288;word-break:break-all;">Link direto: <a href="${bookUrl}" style="color:#6d28d9;">${bookUrl}</a></p>
  `);

  const text =
    `Olá, ${book.buyer_name}! Pagamento Pix confirmado (${brl(book.price_cents)}) para o livro "${book.title || "Meu livro"}".\n\n` +
    `Já estamos ilustrando as ${book.pages_total} páginas de ${book.child?.name || "sua criança"}. Acompanhe aqui:\n${bookUrl}\n`;

  return sendResendEmail({
    to: book.buyer_email,
    subject: `💜 Pagamento confirmado! Ilustrando o livro de ${book.child?.name || "sua criança"}`,
    html,
    text,
  });
}

/** E-mail enviado uma única vez quando todas as páginas do livro ficam prontas. */
export async function sendBookReadyEmail(book: BookRow): Promise<boolean> {
  const base = siteUrl();
  const bookUrl = `${base}/livro/${book.id}`;
  const buyerName = escapeHtml(book.buyer_name.split(" ")[0] || book.buyer_name);
  const childName = escapeHtml(book.child?.name || "sua criança");
  const title = escapeHtml(book.title || `O livro mágico de ${book.child?.name || "você"}`);
  const coverHtml = book.cover_url
    ? `<div style="margin:0 0 20px;text-align:center;"><img src="${escapeHtml(book.cover_url)}" alt="${title}" style="width:220px;height:220px;object-fit:cover;border-radius:18px;box-shadow:0 8px 20px rgba(31,22,53,0.16);" /></div>`
    : "";

  const html = emailShell(`
    <p style="margin:0 0 10px;font-size:15px;font-weight:700;color:#6d28d9;">🎉 Seu livro mágico ficou pronto!</p>
    <h1 style="margin:0 0 16px;font-size:24px;line-height:1.25;color:#1f1635;">${title}</h1>
    ${coverHtml}
    <p style="margin:0 0 16px;font-size:15px;line-height:1.6;color:#4a3f63;">
      Olá, ${buyerName}! Todas as <b>${book.pages_total} páginas ilustradas</b> do livro de ${childName} já estão prontas para ler com narração em voz alta, baixar em PDF para imprimir e compartilhar com a família.
    </p>
    <div style="text-align:center;margin:24px 0;">
      <a href="${bookUrl}" style="display:inline-block;background:#f59e0b;color:#1f1635;font-weight:800;font-size:16px;text-decoration:none;padding:14px 26px;border-radius:999px;">
        📖 Abrir Livro e Baixar PDF
      </a>
    </div>
    <p style="margin:0;font-size:12px;color:#6e6288;word-break:break-all;">Guarde este link mágico: <a href="${bookUrl}" style="color:#6d28d9;">${bookUrl}</a></p>
  `);

  const text =
    `🎉 O livro "${book.title || "Meu livro"}" de ${book.child?.name || "sua criança"} ficou pronto!\n\n` +
    `Leia com narração em áudio ou baixe o PDF em alta resolução aqui:\n${bookUrl}\n`;

  return sendResendEmail({
    to: book.buyer_email,
    subject: `📖✨ O livro "${book.title || book.child?.name || "Coruja Lulu"}" está pronto!`,
    html,
    text,
  });
}
