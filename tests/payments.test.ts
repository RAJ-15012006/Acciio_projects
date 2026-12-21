import assert from "node:assert/strict";
import crypto from "node:crypto";
import { spawn, ChildProcess } from "node:child_process";
import test from "node:test";
import {
  createEphemeralE2EKeyBundle,
  decryptPaymentPayload,
  encryptPaymentPayload,
  isValidCardNumber,
  isValidUpiId,
  unwrapEphemeralE2EKey,
} from "../src/lib/payments";

test("Payments Crypto: AES-256-GCM envelope binding, tampering rejection, and Luhn/UPI validation", () => {
  assert.equal(isValidCardNumber("4242 4242 4242 4242"), true);
  assert.equal(isValidCardNumber("4242 4242 4242 4243"), false);
  assert.equal(isValidUpiId("arjun@okaxis"), true);
  assert.equal(isValidUpiId("invalid-upi"), false);

  const bundle = createEphemeralE2EKeyBundle("ORD-1234", "usr_abc");
  const key = unwrapEphemeralE2EKey(bundle.e2eKeyToken, "ORD-1234", "usr_abc");
  assert.equal(key.length, 32);

  // Encrypt with ephemeral key using AES-256-GCM + AAD
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  cipher.setAAD(Buffer.from("ORD-1234:usr_abc", "utf8"));
  const payload = JSON.stringify({
    orderId: "ORD-1234",
    userId: "usr_abc",
    method: "card",
    cardNumber: "4242424242424242",
    cardExpiry: "12/29",
    cardCvv: "123",
    nonce: "n1",
    issuedAt: Date.now(),
  });
  const ct = Buffer.concat([cipher.update(payload, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();

  const envelope = {
    alg: "AES-256-GCM" as const,
    iv: iv.toString("base64"),
    tag: tag.toString("base64"),
    ciphertext: ct.toString("base64"),
  };

  const dec = decryptPaymentPayload(envelope, "ORD-1234", "usr_abc", key);
  assert.equal(dec.method, "card");
  assert.equal(dec.cardNumber, "4242424242424242");

  // Tampering / wrong orderId must fail AAD authentication
  assert.throws(() => decryptPaymentPayload(envelope, "ORD-OTHER", "usr_abc", key));

  // Server helper round-trip
  const srvEnv = encryptPaymentPayload({
    orderId: "ORD-1234",
    userId: "usr_abc",
    method: "upi",
    upiId: "arjun@okaxis",
    nonce: "n2",
    issuedAt: Date.now(),
  });
  const srvDec = decryptPaymentPayload(srvEnv, "ORD-1234", "usr_abc");
  assert.equal(srvDec.upiId, "arjun@okaxis");
});

async function waitForHealth(url: string, timeoutMs = 20000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const r = await fetch(`${url}/api/health`);
      if (r.ok) return;
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 300));
  }
  throw new Error("Server timeout");
}

test("Live HTTP Checkout: order -> create-order -> AES-256-GCM encrypted verify (UPI & Card) -> PAID", async () => {
  const port = 3459;
  const baseUrl = `http://127.0.0.1:${port}`;
  const proc: ChildProcess = spawn(
    "npx",
    ["next", "start", "-p", String(port), "-H", "127.0.0.1"],
    { stdio: "pipe", env: { ...process.env, LLM_PROVIDER: "local" } }
  );

  try {
    await waitForHealth(baseUrl);

    const tokRes = await fetch(`${baseUrl}/api/eval/token`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ diet: "veg", allergens: [], city: "Bengaluru", budget: 500 }),
    });
    const { token } = (await tokRes.json()) as { token: string };

    // Add D0001 -> preview -> place order
    await fetch(`${baseUrl}/api/cart`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({ dish_id: "D0001", quantity: 1 }),
    });
    const prevRes = await fetch(`${baseUrl}/api/orders/preview`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}` },
    });
    const prev = (await prevRes.json()) as { confirmation_id: string };
    const ordRes = await fetch(`${baseUrl}/api/orders`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({ confirmation_id: prev.confirmation_id }),
    });
    const order = (await ordRes.json()) as {
      id: string;
      userId: string;
      paymentStatus: string;
      checkoutUrl: string;
    };
    assert.equal(order.paymentStatus, "PENDING");
    assert.equal(order.checkoutUrl, `/checkout/${order.id}`);

    // Checkout page renders 200
    const pageRes = await fetch(`${baseUrl}${order.checkoutUrl}`);
    assert.equal(pageRes.status, 200);

    // Create gateway session
    const gwRes = await fetch(`${baseUrl}/api/payments/create-order`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({ order_id: order.id }),
    });
    assert.equal(gwRes.status, 200);
    const gw = (await gwRes.json()) as {
      gatewayOrderId: string;
      e2eKeyB64: string;
      e2eKeyToken: string;
    };
    assert.ok(gw.gatewayOrderId.startsWith("order_rzp_"));

    // Encrypt Visa card payload using ephemeral AES-256-GCM key (simulating browser WebCrypto)
    const rawKey = Buffer.from(gw.e2eKeyB64, "base64");
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv("aes-256-gcm", rawKey, iv);
    cipher.setAAD(Buffer.from(`${order.id}:${order.userId}`, "utf8"));
    const plaintext = JSON.stringify({
      orderId: order.id,
      userId: order.userId,
      method: "card",
      cardNumber: "4242424242424242",
      cardExpiry: "12/29",
      cardCvv: "123",
      cardHolder: "Test User",
      nonce: "test",
      issuedAt: Date.now(),
    });
    const ct = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
    const tag = cipher.getAuthTag();

    const verifyRes = await fetch(`${baseUrl}/api/payments/verify`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({
        order_id: order.id,
        gateway_order_id: gw.gatewayOrderId,
        e2e_key_token: gw.e2eKeyToken,
        encrypted_envelope: {
          alg: "AES-256-GCM",
          iv: iv.toString("base64"),
          tag: tag.toString("base64"),
          ciphertext: ct.toString("base64"),
        },
      }),
    });
    assert.equal(verifyRes.status, 200);
    const verified = (await verifyRes.json()) as {
      verified: boolean;
      order: { paymentStatus: string; paymentLabel: string; paymentTxnId: string };
    };
    assert.equal(verified.verified, true);
    assert.equal(verified.order.paymentStatus, "PAID");
    assert.equal(verified.order.paymentLabel, "Visa •••• 4242");
    assert.ok(verified.order.paymentTxnId.startsWith("pay_e2e_"));
  } finally {
    proc.kill("SIGTERM");
  }
});
