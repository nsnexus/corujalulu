import { NextResponse } from "next/server";
import { getPixChargeStatus, verifyGatewayWebhookSignature } from "@/lib/nsnexus-pay";
import { markPaid } from "@/lib/books";
import { isUuid } from "@/lib/format";

export const dynamic = "force-dynamic";

interface GatewayWebhookPayload {
  event?: string;
  appId?: string;
  externalOrderId?: string;
  txid?: string;
  amount?: number;
  status?: string;
  paidAt?: string;
}

/**
 * Webhook receptor do NSNexus Pay Gateway (Efí Pix).
 * Valida o header `x-gateway-signature` / `x-gateway-secret`, confirma o status
 * no gateway (quando disponível) e libera o livro.
 */
export async function POST(req: Request) {
  if (!verifyGatewayWebhookSignature(req)) {
    console.warn("[webhook/payment] assinatura inválida");
    return NextResponse.json({ error: "Não autorizado: assinatura inválida" }, { status: 401 });
  }

  let payload: GatewayWebhookPayload = {};
  try {
    payload = (await req.json()) as GatewayWebhookPayload;
  } catch {
    return NextResponse.json({ error: "JSON inválido" }, { status: 400 });
  }

  const { event, externalOrderId, txid, amount, status } = payload;
  if (event !== "payment.approved" || status !== "PAID" || !externalOrderId) {
    return NextResponse.json({ ignored: true });
  }
  if (!isUuid(externalOrderId)) {
    return NextResponse.json({ error: "externalOrderId inválido" }, { status: 400 });
  }

  try {
    let verifiedAmount = Number(amount || 0);

    if (txid) {
      const charge = await getPixChargeStatus(txid).catch(() => null);
      if (charge) {
        if (charge.status !== "PAID") {
          return NextResponse.json({ ignored: true, reason: "charge_not_paid" });
        }
        verifiedAmount = Number(charge.paidAmount ?? charge.amount ?? verifiedAmount);
      }
    }

    await markPaid(externalOrderId, {
      txid: txid || `gw-${externalOrderId}`,
      amount: verifiedAmount,
      raw: payload,
    });

    return NextResponse.json({ success: true });
  } catch (e) {
    console.error("[webhook/payment]", (e as Error).message);
    return NextResponse.json({ error: "falha" }, { status: 500 });
  }
}
