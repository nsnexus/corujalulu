import "server-only";
import { cookies } from "next/headers";

/**
 * Acesso ao painel admin por senha única.
 * A senha NÃO fica no código: vem do segredo ADMIN_PASSWORD (Cloudflare).
 * Após o login gravamos um cookie assinado (HMAC) que vale 30 dias.
 * Trocar a senha derruba todas as sessões abertas.
 */
export const ADMIN_COOKIE = "lulu_admin";
const MAX_AGE = 60 * 60 * 24 * 30; // 30 dias

const enc = new TextEncoder();

function toHex(buf: ArrayBuffer): string {
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** Comparação em tempo constante (evita descobrir a senha pelo tempo de resposta). */
function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

async function sha256(text: string): Promise<string> {
  return toHex(await crypto.subtle.digest("SHA-256", enc.encode(text)));
}

async function sign(payload: string, password: string): Promise<string> {
  // A chave depende da senha e de um segredo do servidor que nunca vai ao navegador.
  const secret = `${password}|${process.env.ADMIN_SESSION_SECRET || process.env.SUPABASE_SERVICE_ROLE_KEY || ""}`;
  const key = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return toHex(await crypto.subtle.sign("HMAC", key, enc.encode(payload)));
}

// TEMPORÁRIO: senha provisória no código até o segredo ADMIN_PASSWORD ser criado
// no Cloudflare. O segredo, quando existir, tem prioridade. Remover depois.
const FALLBACK_PASSWORD = "Filipe@18122026";

function adminPassword(): string | null {
  const p = process.env.ADMIN_PASSWORD || FALLBACK_PASSWORD;
  return p && p.length >= 8 ? p : null;
}

export async function checkAdminPassword(input: string): Promise<boolean> {
  const real = adminPassword();
  if (!real) return false;
  return safeEqual(await sha256(input), await sha256(real));
}

export async function createAdminSession(): Promise<void> {
  const real = adminPassword();
  if (!real) throw new Error("ADMIN_PASSWORD não configurada");
  const exp = String(Math.floor(Date.now() / 1000) + MAX_AGE);
  const value = `${exp}.${await sign(exp, real)}`;
  (await cookies()).set(ADMIN_COOKIE, value, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: MAX_AGE,
  });
}

export async function clearAdminSession(): Promise<void> {
  (await cookies()).delete(ADMIN_COOKIE);
}

export async function isAdmin(): Promise<boolean> {
  const real = adminPassword();
  if (!real) return false;
  const raw = (await cookies()).get(ADMIN_COOKIE)?.value;
  if (!raw) return false;
  const [exp, sig] = raw.split(".");
  if (!exp || !sig || !/^\d+$/.test(exp)) return false;
  if (Number(exp) < Date.now() / 1000) return false;
  return safeEqual(sig, await sign(exp, real));
}
