import "server-only";
import { env, siteUrl } from "@/lib/env";
import { BRAND, getPlan } from "@/lib/catalog";
import type { BookRow } from "@/lib/types";

const DEFAULT_GATEWAY_URL = "https://nsmusic.nsnexus.com.br";

function gatewayUrl(): string {
  return (process.env.NSNEXUS_GATEWAY_URL || DEFAULT_GATEWAY_URL).trim().replace(/\/$/, "");
}

function gatewayKey(): string {
  return env("NSNEXUS_GATEWAY_API_KEY").trim();
}

function gatewayAppId(): string {
  return (process.env.NSNEXUS_GATEWAY_APP_ID || "corujalulu").trim();
}

function webhookSecret(): string {
  return (process.env.NSNEXUS_GATEWAY_WEBHOOK_SECRET || process.env.NSNEXUS_GATEWAY_API_KEY || "").trim();
}

export interface GatewayPixCharge {
  txid: string;
  pixCopiaECola: string;
  status: string;
  amount: number;
  appId: string;
  externalOrderId: string;
  createdAt: string;
}

export interface GatewayChargeStatus {
  txid: string;
  appId: string;
  externalOrderId: string;
  amount: number;
  status: "PENDING" | "PAID" | string;
  paidAt: string | null;
  paidAmount: number | null;
  createdAt?: string;
  updatedAt?: string;
}

/** Cria uma cobrança Pix via Gateway Centralizado NSNexus (Efí). */
export async function createPixCharge(book: BookRow): Promise<GatewayPixCharge> {
  const plan = getPlan(book.plan_id);
  const amount = Number((book.price_cents / 100).toFixed(2));
  const titlePart = book.title ? ` - ${book.title}` : "";
  const description = `${BRAND.name}: ${plan?.name ?? "Livro"}${titlePart}`.slice(0, 140);

  const res = await fetch(`${gatewayUrl()}/api/gateway/v1/charges`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Gateway-Api-Key": gatewayKey(),
    },
    body: JSON.stringify({
      appId: gatewayAppId(),
      externalOrderId: book.id,
      amount,
      description,
      webhookUrl: `${siteUrl()}/api/webhooks/payment`,
      webhookSecret: webhookSecret() || undefined,
      payer: {
        name: book.buyer_name,
        email: book.buyer_email,
      },
    }),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    throw new Error(`NSNexus Gateway ${res.status}: ${errText.slice(0, 300)}`);
  }

  const data = (await res.json()) as Partial<GatewayPixCharge>;
  if (!data.txid || !data.pixCopiaECola) {
    throw new Error("Resposta inválida do gateway Pix (txid/pixCopiaECola ausentes).");
  }
  return data as GatewayPixCharge;
}

/** Consulta o status atual da cobrança no Gateway (com auto-reconciliação na Efí). */
export async function getPixChargeStatus(txid: string): Promise<GatewayChargeStatus | null> {
  if (!txid) return null;
  const res = await fetch(`${gatewayUrl()}/api/gateway/v1/charges/${encodeURIComponent(txid)}`, {
    headers: {
      "X-Gateway-Api-Key": gatewayKey(),
    },
  });
  if (!res.ok) return null;
  return (await res.json()) as GatewayChargeStatus;
}

/** Compara em tempo constante o segredo recebido no webhook (x-gateway-signature / x-gateway-secret). */
export function verifyGatewayWebhookSignature(req: Request): boolean {
  const expected = webhookSecret();
  if (!expected) return false;

  const received = (
    req.headers.get("x-gateway-signature") ||
    req.headers.get("x-gateway-secret") ||
    ""
  ).trim();

  if (!received || received.length !== expected.length) return false;
  let diff = 0;
  for (let i = 0; i < expected.length; i++) {
    diff |= expected.charCodeAt(i) ^ received.charCodeAt(i);
  }
  return diff === 0;
}
