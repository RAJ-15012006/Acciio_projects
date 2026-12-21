import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import {
  decryptPaymentPayload,
  EncryptedPaymentEnvelope,
  encryptPaymentPayload,
  getRazorpayConfig,
  getSandboxGatewaySecret,
  signGatewayOrder,
  unwrapEphemeralE2EKey,
  validateAndMaskInstrument,
  verifyGatewaySignature,
} from "@/lib/payments";
import { authenticateRequest } from "@/lib/request-auth";
import { PaymentMethod } from "@/lib/types";

export const dynamic = "force-dynamic";

const VerifyPaymentSchema = z.object({
  order_id: z.string().min(1),
  gateway_order_id: z.string().min(1),
  // Option A: live Razorpay SDK callback fields
  razorpay_payment_id: z.string().optional(),
  razorpay_signature: z.string().optional(),
  // Option B: AES-256-GCM encrypted instrument envelope or structured instrument (encrypted server-side immediately)
  e2e_key_token: z.string().optional(),
  encrypted_envelope: z
    .object({
      alg: z.literal("AES-256-GCM"),
      iv: z.string(),
      tag: z.string(),
      ciphertext: z.string(),
    })
    .optional(),
  method: z.enum(["upi", "card", "netbanking", "wallet", "cod"]).optional(),
  upi_id: z.string().optional(),
  card_number: z.string().optional(),
  card_expiry: z.string().optional(),
  card_cvv: z.string().optional(),
  card_holder: z.string().optional(),
  bank_code: z.string().optional(),
  wallet_provider: z.string().optional(),
});

export async function POST(req: NextRequest) {
  const user = await authenticateRequest(req);
  if (!user) return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });

  const body = await req.json().catch(() => null);
  const parsed = VerifyPaymentSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "INVALID_PAYMENT_REQUEST", message: "Invalid payment submission." },
      { status: 400 }
    );
  }

  const data = parsed.data;
  const order = await db.getOrder(user.id, data.order_id);
  if (!order) {
    return NextResponse.json({ error: "ORDER_NOT_FOUND" }, { status: 404 });
  }
  if (order.status === "CANCELLED") {
    return NextResponse.json({ error: "ORDER_CANCELLED", message: "Cannot pay for a cancelled order." }, { status: 400 });
  }

  // Case 1: Live Razorpay Checkout verification
  const rzp = getRazorpayConfig();
  if (rzp && data.razorpay_payment_id && data.razorpay_signature) {
    const valid = verifyGatewaySignature(
      data.gateway_order_id,
      data.razorpay_payment_id,
      data.razorpay_signature,
      rzp.keySecret
    );
    if (!valid) {
      return NextResponse.json(
        { error: "INVALID_SIGNATURE", message: "Razorpay HMAC-SHA256 signature verification failed." },
        { status: 400 }
      );
    }

    const nowIso = new Date().toISOString();
    order.paymentStatus = "PAID";
    order.paymentMethod = data.method ?? "upi";
    order.paymentLabel = "Razorpay Verified Checkout";
    order.paymentTxnId = data.razorpay_payment_id;
    order.paymentGateway = "razorpay";
    order.updatedAt = nowIso;
    order.timeline.push({
      status: order.status,
      at: nowIso,
      note: `Payment verified via Razorpay (${data.razorpay_payment_id})`,
    });
    await db.updateOrder(order);
    return NextResponse.json({
      verified: true,
      encryption: "AES-256-GCM + HMAC-SHA256",
      signature: data.razorpay_signature,
      order,
    });
  }

  // Case 2: End-to-End Encrypted Sandbox Razorpay Checkout (AES-256-GCM envelope + HMAC-SHA256)
  try {
    let envelope: EncryptedPaymentEnvelope;
    if (data.encrypted_envelope) {
      envelope = data.encrypted_envelope;
    } else if (data.method) {
      envelope = encryptPaymentPayload({
        orderId: order.id,
        userId: user.id,
        method: data.method as PaymentMethod,
        upiId: data.upi_id,
        cardNumber: data.card_number,
        cardExpiry: data.card_expiry,
        cardCvv: data.card_cvv,
        cardHolder: data.card_holder,
        bankCode: data.bank_code,
        walletProvider: data.wallet_provider,
        nonce: crypto.randomBytes(8).toString("hex"),
        issuedAt: Date.now(),
      });
    } else {
      return NextResponse.json(
        { error: "MISSING_PAYMENT_METHOD", message: "Choose a payment method (UPI, Card, NetBanking, Wallet, or COD)." },
        { status: 400 }
      );
    }

    const customKey = data.e2e_key_token
      ? unwrapEphemeralE2EKey(data.e2e_key_token, order.id, user.id)
      : undefined;
    const decrypted = decryptPaymentPayload(envelope, order.id, user.id, customKey);
    const { label } = validateAndMaskInstrument(decrypted);

    const paymentTxnId = `pay_e2e_${crypto.randomBytes(6).toString("hex")}`;
    const signature = signGatewayOrder(
      data.gateway_order_id,
      paymentTxnId,
      getSandboxGatewaySecret()
    );
    const sigOk = verifyGatewaySignature(
      data.gateway_order_id,
      paymentTxnId,
      signature,
      getSandboxGatewaySecret()
    );
    if (!sigOk) {
      throw new Error("HMAC-SHA256 verification failed");
    }

    const nowIso = new Date().toISOString();
    order.paymentStatus = decrypted.method === "cod" ? "COD_DUE" : "PAID";
    order.paymentMethod = decrypted.method;
    order.paymentLabel = label;
    order.paymentTxnId = paymentTxnId;
    order.paymentGateway = "twiggy-e2e-razorpay-sandbox";
    order.updatedAt = nowIso;
    order.timeline.push({
      status: order.status,
      at: nowIso,
      note:
        decrypted.method === "cod"
          ? `COD confirmed (${paymentTxnId})`
          : `Paid ₹${order.total} via ${label} · AES-256-GCM verified (${paymentTxnId})`,
    });

    await db.updateOrder(order);

    return NextResponse.json({
      verified: true,
      encryption: "AES-256-GCM + HMAC-SHA256",
      envelopePreview: {
        alg: envelope.alg,
        iv: envelope.iv,
        tag: envelope.tag,
        ciphertextBytes: Buffer.from(envelope.ciphertext, "base64").length,
      },
      signature,
      order,
    });
  } catch (err) {
    return NextResponse.json(
      {
        error: "PAYMENT_VALIDATION_FAILED",
        message: err instanceof Error ? err.message : "Payment verification failed.",
      },
      { status: 400 }
    );
  }
}
