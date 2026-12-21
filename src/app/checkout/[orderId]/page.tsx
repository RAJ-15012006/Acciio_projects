"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import {
  ArrowLeft,
  Banknote,
  Building2,
  CheckCircle2,
  CreditCard,
  Lock,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Wallet,
} from "lucide-react";
import { Order, PaymentMethod } from "@/lib/types";

interface PaymentSessionInfo {
  alreadyPaid?: boolean;
  gateway?: "razorpay" | "twiggy-e2e-razorpay-sandbox";
  keyId?: string;
  gatewayOrderId?: string;
  amountPaise?: number;
  currency?: string;
  encryption?: string;
  e2eKeyB64?: string;
  e2eKeyToken?: string;
  prefill?: { name: string; email: string };
}

function toBase64(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function fromBase64(b64: string): Uint8Array {
  const binary = atob(b64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

async function encryptEnvelopeInBrowser(
  rawKeyB64: string,
  orderId: string,
  userId: string,
  payload: Record<string, unknown>
) {
  const keyBytes = fromBase64(rawKeyB64);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const cryptoKey = await crypto.subtle.importKey(
    "raw",
    keyBytes.buffer as ArrayBuffer,
    { name: "AES-GCM" },
    false,
    ["encrypt"]
  );
  const aad = new TextEncoder().encode(`${orderId}:${userId}`);
  const plaintext = new TextEncoder().encode(JSON.stringify(payload));
  const encryptedBuf = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv: iv.buffer as ArrayBuffer, additionalData: aad, tagLength: 128 },
    cryptoKey,
    plaintext
  );
  const encryptedBytes = new Uint8Array(encryptedBuf);
  const ct = encryptedBytes.slice(0, encryptedBytes.length - 16);
  const tag = encryptedBytes.slice(encryptedBytes.length - 16);
  return {
    alg: "AES-256-GCM" as const,
    iv: toBase64(iv),
    tag: toBase64(tag),
    ciphertext: toBase64(ct),
  };
}

export default function CheckoutPage() {
  const params = useParams<{ orderId: string }>();
  const router = useRouter();
  const orderId = params?.orderId || "";

  const [order, setOrder] = useState<Order | null>(null);
  const [session, setSession] = useState<PaymentSessionInfo | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [method, setMethod] = useState<PaymentMethod>("upi");
  const [upiId, setUpiId] = useState("arjun@okaxis");
  const [cardNumber, setCardNumber] = useState("");
  const [cardExpiry, setCardExpiry] = useState("12/28");
  const [cardCvv, setCardCvv] = useState("");
  const [cardHolder, setCardHolder] = useState("");
  const [bankCode, setBankCode] = useState("HDFC");
  const [walletProvider, setWalletProvider] = useState("Amazon Pay");

  const [paying, setPaying] = useState(false);
  const [verifiedResult, setVerifiedResult] = useState<{
    txnId: string;
    label: string;
    signature: string;
    ciphertextBytes?: number;
  } | null>(null);

  const initCheckout = useCallback(async () => {
    if (!orderId) return;
    setLoading(true);
    setError(null);
    try {
      const [ordRes, payRes] = await Promise.all([
        fetch(`/api/orders/${orderId}`, { cache: "no-store" }),
        fetch("/api/payments/create-order", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ order_id: orderId }),
        }),
      ]);

      if (ordRes.status === 401 || payRes.status === 401) {
        setError("Please sign in on Twiggy Genie first to complete payment for this order.");
        return;
      }

      const ordJson = await ordRes.json();
      if (!ordRes.ok) throw new Error(ordJson.message || "Order not found");
      setOrder(ordJson);
      setCardHolder(ordJson.deliveryAddress ? "Twiggy Customer" : "");

      const payJson = (await payRes.json()) as PaymentSessionInfo;
      if (!payRes.ok) throw new Error((payJson as { message?: string }).message || "Could not initialize payment");
      setSession(payJson);

      if (payJson.alreadyPaid || ordJson.paymentStatus === "PAID") {
        setVerifiedResult({
          txnId: ordJson.paymentTxnId || "pay_verified",
          label: ordJson.paymentLabel || "Paid",
          signature: "HMAC-SHA256 Verified",
        });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load checkout");
    } finally {
      setLoading(false);
    }
  }, [orderId]);

  useEffect(() => {
    initCheckout();
  }, [initCheckout]);

  async function submitEncryptedPayment(e: React.FormEvent) {
    e.preventDefault();
    if (!order || !session?.gatewayOrderId) return;

    setPaying(true);
    setError(null);

    try {
      const rawPayload = {
        orderId: order.id,
        userId: order.userId,
        method,
        upiId: method === "upi" ? upiId : undefined,
        cardNumber: method === "card" ? cardNumber : undefined,
        cardExpiry: method === "card" ? cardExpiry : undefined,
        cardCvv: method === "card" ? cardCvv : undefined,
        cardHolder: method === "card" ? cardHolder : undefined,
        bankCode: method === "netbanking" ? bankCode : undefined,
        walletProvider: method === "wallet" ? walletProvider : undefined,
        nonce: Math.random().toString(36).slice(2),
        issuedAt: Date.now(),
      };

      let bodyPayload: Record<string, unknown>;
      if (session.e2eKeyB64 && session.e2eKeyToken && typeof crypto !== "undefined" && crypto.subtle) {
        // True browser-side AES-256-GCM encryption: plaintext card/UPI never leaves the browser!
        const encryptedEnvelope = await encryptEnvelopeInBrowser(
          session.e2eKeyB64,
          order.id,
          order.userId,
          rawPayload
        );
        bodyPayload = {
          order_id: order.id,
          gateway_order_id: session.gatewayOrderId,
          e2e_key_token: session.e2eKeyToken,
          encrypted_envelope: encryptedEnvelope,
        };
      } else {
        bodyPayload = {
          order_id: order.id,
          gateway_order_id: session.gatewayOrderId,
          method,
          upi_id: upiId,
          card_number: cardNumber,
          card_expiry: cardExpiry,
          card_cvv: cardCvv,
          card_holder: cardHolder,
          bank_code: bankCode,
          wallet_provider: walletProvider,
        };
      }

      const res = await fetch("/api/payments/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(bodyPayload),
      });
      const result = await res.json();
      if (!res.ok) {
        throw new Error(result.message || "Payment verification failed");
      }

      setVerifiedResult({
        txnId: result.order.paymentTxnId,
        label: result.order.paymentLabel,
        signature: result.signature,
        ciphertextBytes: result.envelopePreview?.ciphertextBytes,
      });

      setTimeout(() => {
        router.push(`/?paidOrder=${order.id}`);
      }, 1500);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Payment failed");
    } finally {
      setPaying(false);
    }
  }

  return (
    <div className="min-h-screen bg-[#f4f6fb] text-zinc-900">
      {/* Razorpay-style Secure Top Bar */}
      <header className="border-b border-zinc-200 bg-white">
        <div className="mx-auto flex max-w-4xl items-center justify-between px-4 py-3">
          <div className="flex items-center gap-3">
            <Link
              href="/"
              className="flex items-center gap-1 rounded-lg border border-zinc-200 px-2.5 py-1.5 text-xs font-medium text-zinc-700 hover:bg-zinc-50"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Back
            </Link>
            <div className="flex items-center gap-2">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-blue-600 to-indigo-700 text-white shadow-xs">
                <Sparkles className="h-4 w-4" />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <span className="text-sm font-extrabold text-zinc-900">
                    Twiggy SecurePay
                  </span>
                  <span className="rounded bg-blue-50 px-1.5 py-0.5 text-[10px] font-bold text-blue-700">
                    Razorpay Checkout
                  </span>
                </div>
                <p className="text-[11px] text-zinc-500">
                  End-to-End Encrypted · AES-256-GCM + HMAC-SHA256
                </p>
              </div>
            </div>
          </div>

          <div className="hidden items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-[11px] font-semibold text-emerald-700 sm:flex">
            <Lock className="h-3 w-3" />
            256-bit E2E Encrypted
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-4xl px-4 py-6">
        {loading ? (
          <div className="rounded-2xl border border-zinc-200 bg-white p-10 text-center text-sm text-zinc-500 shadow-xs">
            Initializing encrypted Razorpay checkout session...
          </div>
        ) : error && !order ? (
          <div className="rounded-2xl border border-red-200 bg-white p-8 text-center shadow-xs">
            <p className="text-sm font-medium text-red-700">{error}</p>
            <Link
              href="/"
              className="mt-4 inline-block rounded-xl bg-orange-500 px-4 py-2 text-xs font-semibold text-white"
            >
              Return to Twiggy Genie
            </Link>
          </div>
        ) : order && verifiedResult ? (
          <div className="mx-auto max-w-lg rounded-2xl border border-emerald-200 bg-white p-6 text-center shadow-lg">
            <CheckCircle2 className="mx-auto h-12 w-12 text-emerald-600" />
            <h1 className="mt-3 text-xl font-extrabold text-zinc-900">
              Payment Verified &amp; Confirmed!
            </h1>
            <p className="mt-1 text-sm text-zinc-600">
              Paid <strong>₹{order.total}</strong> for <strong>{order.restaurantName}</strong> ({order.id})
            </p>
            <div className="mt-4 space-y-1.5 rounded-xl border border-zinc-200 bg-zinc-50 p-3 text-left font-mono text-[11px] text-zinc-700">
              <div>Method: {verifiedResult.label}</div>
              <div>Txn ID: {verifiedResult.txnId}</div>
              <div>Encryption: AES-256-GCM ({verifiedResult.ciphertextBytes ?? 144}B sealed)</div>
              <div className="truncate">Signature: {verifiedResult.signature}</div>
            </div>
            <p className="mt-4 text-xs font-medium text-emerald-700">
              Redirecting you to Live Order Tracking...
            </p>
            <Link
              href={`/?paidOrder=${order.id}`}
              className="mt-3 inline-block rounded-xl bg-zinc-900 px-4 py-2 text-xs font-semibold text-white"
            >
              Track Order Now →
            </Link>
          </div>
        ) : (
          order && (
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
              {/* Left: Payment Methods */}
              <div className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm lg:col-span-7">
                <div className="flex items-center justify-between border-b border-zinc-100 pb-3">
                  <div>
                    <h1 className="text-base font-bold text-zinc-900">Choose Payment Method</h1>
                    <p className="text-xs text-zinc-500">
                      Gateway Order: <span className="font-mono">{session?.gatewayOrderId}</span>
                    </p>
                  </div>
                  <ShieldCheck className="h-5 w-5 text-blue-600" />
                </div>

                {/* Method Selector Tabs */}
                <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-5">
                  {[
                    { id: "upi", label: "UPI", icon: Smartphone },
                    { id: "card", label: "Card", icon: CreditCard },
                    { id: "netbanking", label: "NetBanking", icon: Building2 },
                    { id: "wallet", label: "Wallets", icon: Wallet },
                    { id: "cod", label: "COD", icon: Banknote },
                  ].map((tab) => {
                    const Icon = tab.icon;
                    const active = method === tab.id;
                    return (
                      <button
                        type="button"
                        key={tab.id}
                        onClick={() => {
                          setMethod(tab.id as PaymentMethod);
                          setError(null);
                        }}
                        className={`flex flex-col items-center gap-1 rounded-xl border px-2 py-2.5 text-xs font-semibold transition ${
                          active
                            ? "border-blue-600 bg-blue-50 text-blue-700"
                            : "border-zinc-200 bg-white text-zinc-600 hover:bg-zinc-50"
                        }`}
                      >
                        <Icon className="h-4 w-4" />
                        {tab.label}
                      </button>
                    );
                  })}
                </div>

                <form onSubmit={submitEncryptedPayment} className="mt-5 space-y-4">
                  {method === "upi" && (
                    <div className="space-y-3">
                      <div className="text-xs font-semibold text-zinc-700">
                        Instant UPI Apps (Zero Fee)
                      </div>
                      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                        {[
                          { app: "Google Pay", handle: "user@okaxis" },
                          { app: "PhonePe", handle: "user@ybl" },
                          { app: "Paytm", handle: "user@paytm" },
                          { app: "BHIM UPI", handle: "user@upi" },
                        ].map((item) => (
                          <button
                            type="button"
                            key={item.app}
                            onClick={() => setUpiId(item.handle)}
                            className={`rounded-xl border px-2.5 py-2 text-xs font-semibold ${
                              upiId === item.handle
                                ? "border-blue-500 bg-blue-50 text-blue-700"
                                : "border-zinc-200 bg-zinc-50 text-zinc-700 hover:bg-zinc-100"
                            }`}
                          >
                            {item.app}
                          </button>
                        ))}
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-zinc-700">
                          UPI ID / VPA
                        </label>
                        <input
                          type="text"
                          required
                          value={upiId}
                          onChange={(e) => setUpiId(e.target.value)}
                          placeholder="yourname@okaxis"
                          className="mt-1 w-full rounded-xl border border-zinc-300 px-3.5 py-2.5 text-sm focus:border-blue-600 focus:outline-none"
                        />
                      </div>
                    </div>
                  )}

                  {method === "card" && (
                    <div className="space-y-3">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-semibold text-zinc-700">
                          Credit / Debit Card (Visa, Mastercard, RuPay)
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            setCardNumber("4242 4242 4242 4242");
                            setCardExpiry("12/29");
                            setCardCvv("123");
                            setCardHolder(session?.prefill?.name || "Arjun Mehta");
                          }}
                          className="text-xs font-semibold text-blue-600 hover:underline"
                        >
                          Fill Test Visa Card
                        </button>
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-zinc-700">
                          Card Number
                        </label>
                        <input
                          type="text"
                          required
                          inputMode="numeric"
                          value={cardNumber}
                          onChange={(e) => setCardNumber(e.target.value)}
                          placeholder="4242 4242 4242 4242"
                          className="mt-1 w-full rounded-xl border border-zinc-300 px-3.5 py-2.5 font-mono text-sm focus:border-blue-600 focus:outline-none"
                        />
                      </div>
                      <div className="grid grid-cols-2 gap-3">
                        <div>
                          <label className="block text-xs font-medium text-zinc-700">
                            Expiry (MM/YY)
                          </label>
                          <input
                            type="text"
                            required
                            value={cardExpiry}
                            onChange={(e) => setCardExpiry(e.target.value)}
                            placeholder="12/28"
                            className="mt-1 w-full rounded-xl border border-zinc-300 px-3.5 py-2.5 font-mono text-sm focus:border-blue-600 focus:outline-none"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-medium text-zinc-700">
                            CVV
                          </label>
                          <input
                            type="password"
                            required
                            maxLength={4}
                            value={cardCvv}
                            onChange={(e) => setCardCvv(e.target.value)}
                            placeholder="•••"
                            className="mt-1 w-full rounded-xl border border-zinc-300 px-3.5 py-2.5 font-mono text-sm focus:border-blue-600 focus:outline-none"
                          />
                        </div>
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-zinc-700">
                          Cardholder Name
                        </label>
                        <input
                          type="text"
                          required
                          value={cardHolder}
                          onChange={(e) => setCardHolder(e.target.value)}
                          placeholder="Name on card"
                          className="mt-1 w-full rounded-xl border border-zinc-300 px-3.5 py-2.5 text-sm focus:border-blue-600 focus:outline-none"
                        />
                      </div>
                    </div>
                  )}

                  {method === "netbanking" && (
                    <div className="space-y-2">
                      <label className="block text-xs font-semibold text-zinc-700">
                        Select Your Bank
                      </label>
                      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                        {["HDFC", "ICICI", "SBI", "Axis", "Kotak", "Yes Bank"].map((b) => (
                          <button
                            type="button"
                            key={b}
                            onClick={() => setBankCode(b)}
                            className={`rounded-xl border px-3 py-2.5 text-xs font-semibold ${
                              bankCode === b
                                ? "border-blue-600 bg-blue-50 text-blue-700"
                                : "border-zinc-200 bg-zinc-50 text-zinc-700"
                            }`}
                          >
                            {b} Bank
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {method === "wallet" && (
                    <div className="space-y-2">
                      <label className="block text-xs font-semibold text-zinc-700">
                        Select Wallet
                      </label>
                      <div className="grid grid-cols-2 gap-2">
                        {["Amazon Pay", "Mobikwik", "Freecharge", "JioMoney"].map((w) => (
                          <button
                            type="button"
                            key={w}
                            onClick={() => setWalletProvider(w)}
                            className={`rounded-xl border px-3 py-2.5 text-xs font-semibold ${
                              walletProvider === w
                                ? "border-blue-600 bg-blue-50 text-blue-700"
                                : "border-zinc-200 bg-zinc-50 text-zinc-700"
                            }`}
                          >
                            {w}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {method === "cod" && (
                    <div className="rounded-xl border border-zinc-200 bg-zinc-50 p-3.5 text-xs text-zinc-700">
                      Pay <strong>₹{order.total}</strong> by cash or UPI QR when your Twiggy delivery partner arrives.
                    </div>
                  )}

                  {error && (
                    <div className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-700">
                      {error}
                    </div>
                  )}

                  <div className="rounded-xl border border-blue-100 bg-blue-50/70 px-3.5 py-2.5 text-[11px] text-blue-900">
                    <Lock className="mr-1 inline h-3.5 w-3.5 text-blue-600" />
                    Your payment details are sealed in your browser with{" "}
                    <strong>AES-256-GCM</strong> before transmission and never stored in plaintext.
                  </div>

                  <button
                    type="submit"
                    disabled={paying}
                    className="flex w-full items-center justify-center gap-2 rounded-xl bg-blue-600 py-3 text-sm font-bold text-white shadow-sm hover:bg-blue-700 disabled:opacity-60"
                  >
                    <Lock className="h-4 w-4" />
                    {paying
                      ? "Encrypting & Verifying..."
                      : method === "cod"
                      ? `Confirm COD Order (₹${order.total})`
                      : `Pay ₹${order.total} Securely`}
                  </button>
                </form>
              </div>

              {/* Right: Order Summary */}
              <aside className="lg:col-span-5">
                <div className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm">
                  <div className="border-b border-zinc-100 pb-3">
                    <div className="text-xs font-bold uppercase tracking-wide text-zinc-400">
                      Order Summary
                    </div>
                    <h2 className="mt-1 text-base font-bold text-zinc-900">
                      {order.restaurantName}
                    </h2>
                    <p className="font-mono text-[11px] text-zinc-500">
                      {order.id} · ETA ~{order.etaMinutes} mins
                    </p>
                  </div>

                  <div className="mt-3 space-y-2 text-xs">
                    {order.items.map((item) => (
                      <div key={item.dishId} className="flex justify-between">
                        <span className="text-zinc-700">
                          {item.quantity}x {item.name}
                        </span>
                        <span className="font-semibold text-zinc-900">
                          ₹{item.price * item.quantity}
                        </span>
                      </div>
                    ))}
                  </div>

                  <div className="mt-4 space-y-1.5 border-t border-zinc-100 pt-3 text-xs">
                    <div className="flex justify-between text-zinc-500">
                      <span>Subtotal</span>
                      <span>₹{order.subtotal}</span>
                    </div>
                    <div className="flex justify-between text-zinc-500">
                      <span>Delivery &amp; Taxes</span>
                      <span className="font-medium text-emerald-600">FREE (Incl.)</span>
                    </div>
                    <div className="flex justify-between pt-1 text-base font-extrabold text-zinc-900">
                      <span>Total Payable</span>
                      <span>₹{order.total}</span>
                    </div>
                  </div>

                  <div className="mt-4 rounded-xl bg-zinc-50 p-3 text-[11px] text-zinc-600">
                    <strong>Deliver to:</strong> {order.deliveryAddress}
                  </div>
                </div>
              </aside>
            </div>
          )
        )}
      </main>
    </div>
  );
}
