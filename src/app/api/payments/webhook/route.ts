import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { verifyWebhookSignature } from "@/lib/payments";
import { PaymentMethod } from "@/lib/types";

export const dynamic = "force-dynamic";

interface RazorpayWebhookPayload {
  event?: string;
  account_id?: string;
  payload?: {
    payment?: {
      entity?: {
        id?: string;
        order_id?: string;
        status?: string;
        method?: string;
        vpa?: string;
        card?: { network?: string; last4?: string };
        notes?: { twiggy_order_id?: string };
      };
    };
    refund?: {
      entity?: {
        id?: string;
        payment_id?: string;
        amount?: number;
        status?: string;
        notes?: { twiggy_order_id?: string };
      };
    };
  };
}

/**
 * Razorpay Webhook receiver (`POST /api/payments/webhook`)
 * - Verifies HMAC-SHA256 `x-razorpay-signature` over raw request body
 * - Enforces replay-safe idempotency via `x-razorpay-event-id`
 * - Reconciles `payment.captured`, `payment.failed`, and `refund.processed`
 */
export async function POST(req: NextRequest) {
  const rawBody = await req.text();
  const signature = req.headers.get("x-razorpay-signature");

  if (!verifyWebhookSignature(rawBody, signature)) {
    return NextResponse.json(
      { error: "INVALID_WEBHOOK_SIGNATURE", message: "Webhook HMAC-SHA256 signature mismatch." },
      { status: 401 }
    );
  }

  let body: RazorpayWebhookPayload;
  try {
    body = JSON.parse(rawBody) as RazorpayWebhookPayload;
  } catch {
    return NextResponse.json({ error: "INVALID_JSON" }, { status: 400 });
  }

  const eventType = body.event || "unknown";
  const eventId =
    req.headers.get("x-razorpay-event-id")?.trim() ||
    `wh_${crypto.createHash("sha256").update(rawBody).digest("hex").slice(0, 16)}`;

  const isFirstProcessing = await db.markWebhookEventOnce(eventId, eventType);
  if (!isFirstProcessing) {
    return NextResponse.json({
      ok: true,
      idempotentReplay: true,
      eventId,
      eventType,
    });
  }

  const paymentEntity = body.payload?.payment?.entity;
  const refundEntity = body.payload?.refund?.entity;

  const targetOrderId =
    paymentEntity?.notes?.twiggy_order_id ||
    refundEntity?.notes?.twiggy_order_id ||
    undefined;

  let order = targetOrderId ? await db.getOrderByIdGlobal(targetOrderId) : null;
  if (!order && paymentEntity?.id) {
    order = await db.getOrderByPaymentTxnId(paymentEntity.id);
  }
  if (!order && refundEntity?.payment_id) {
    order = await db.getOrderByPaymentTxnId(refundEntity.payment_id);
  }

  if (!order) {
    return NextResponse.json({
      ok: true,
      ignored: true,
      reason: "Order not found for webhook payload",
      eventId,
      eventType,
    });
  }

  const nowIso = new Date().toISOString();

  if (eventType === "payment.captured" && paymentEntity) {
    if (order.paymentStatus !== "PAID" && order.paymentStatus !== "REFUNDED") {
      const m = (paymentEntity.method || "upi") as PaymentMethod;
      const label = paymentEntity.card?.last4
        ? `${paymentEntity.card.network || "Card"} •••• ${paymentEntity.card.last4}`
        : paymentEntity.vpa
        ? `UPI (${paymentEntity.vpa})`
        : `Razorpay (${m})`;

      order.paymentStatus = "PAID";
      order.paymentMethod = m;
      order.paymentLabel = label;
      order.paymentTxnId = paymentEntity.id || order.paymentTxnId;
      order.paymentGateway = "razorpay";
      order.updatedAt = nowIso;
      order.timeline.push({
        status: order.status,
        at: nowIso,
        note: `Webhook payment.captured reconciled (${order.paymentTxnId})`,
      });
      await db.updateOrder(order);
    }
  } else if (eventType === "payment.failed" && paymentEntity) {
    if (order.paymentStatus === "PENDING") {
      order.paymentStatus = "FAILED";
      order.updatedAt = nowIso;
      order.timeline.push({
        status: order.status,
        at: nowIso,
        note: `Webhook payment.failed (${paymentEntity.id ?? "unknown"})`,
      });
      await db.updateOrder(order);
    }
  } else if (eventType === "refund.processed" && refundEntity) {
    order.paymentStatus = "REFUNDED";
    order.refundStatus = "PROCESSED";
    order.refundId = order.refundId || refundEntity.id;
    order.refundAmount =
      order.refundAmount ??
      (typeof refundEntity.amount === "number" ? Math.round(refundEntity.amount / 100) : order.total);
    order.refundedAt = order.refundedAt || nowIso;
    order.updatedAt = nowIso;
    order.timeline.push({
      status: order.status,
      at: nowIso,
      note: `Webhook refund.processed confirmed (${order.refundId})`,
    });
    await db.updateOrder(order);
  }

  return NextResponse.json({
    ok: true,
    idempotentReplay: false,
    eventId,
    eventType,
    orderId: order.id,
    paymentStatus: order.paymentStatus,
    refundStatus: order.refundStatus ?? "NONE",
  });
}
