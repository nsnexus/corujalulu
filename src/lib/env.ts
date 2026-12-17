/** Leitura centralizada de variáveis de ambiente (server-side). */
export function env(name: string, fallback?: string): string {
  const v = process.env[name];
  if (v === undefined || v === "") {
    if (fallback !== undefined) return fallback;
    throw new Error(`Variável de ambiente ausente: ${name}`);
  }
  return v;
}

export const siteUrl = () =>
  (process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3000").replace(/\/$/, "");

export const paymentsDisabled = () => process.env.PAYMENTS_DISABLED === "true";
