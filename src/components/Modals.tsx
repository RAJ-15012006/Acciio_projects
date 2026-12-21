"use client";

import React, { useState } from "react";
import { Check, Copy, KeyRound, ShieldCheck, UserCheck, X } from "lucide-react";
import { ALL_ALLERGENS } from "@/lib/guardrails";
import { SUPPORTED_CITIES } from "@/lib/geo";
import { DietType, PublicUser } from "@/lib/types";

interface AuthModalProps {
  open: boolean;
  onClose: () => void;
  onAuthed: () => void;
}

export function AuthModal({ open, onClose, onAuthed }: AuthModalProps) {
  const [tab, setTab] = useState<"login" | "signup">("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [city, setCity] = useState("Bengaluru");
  const [diet, setDiet] = useState<DietType>("veg");
  const [allergens, setAllergens] = useState<string[]>([]);
  const [budget, setBudget] = useState(500);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;

  const toggleAllergen = (a: string) => {
    setAllergens((prev) => (prev.includes(a) ? prev.filter((x) => x !== a) : [...prev, a]));
  };

  async function quickDemoLogin(demoEmail: string) {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: demoEmail, password: "demo1234" }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || "Demo login failed");
      onAuthed();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Login failed");
    } finally {
      setLoading(false);
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      const url = tab === "login" ? "/api/auth/login" : "/api/auth/signup";
      const payload =
        tab === "login"
          ? { email, password }
          : { email, password, name, city, diet, allergens, budget: Number(budget) || 500 };

      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || "Authentication failed");
      onAuthed();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Authentication failed");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs">
      <div className="w-full max-w-lg rounded-2xl border border-zinc-200 bg-white p-6 shadow-2xl">
        <div className="flex items-center justify-between border-b border-zinc-100 pb-3">
          <h2 className="text-lg font-bold text-zinc-900">Sign in to Twiggy Genie</h2>
          <button
            onClick={onClose}
            aria-label="Close modal"
            className="rounded-lg p-1.5 text-zinc-500 hover:bg-zinc-100"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="mt-4 rounded-xl border border-orange-200 bg-orange-50/70 p-3">
          <p className="text-xs font-semibold uppercase tracking-wide text-orange-800">
            1-Click Demo Accounts (Password: demo1234)
          </p>
          <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-3">
            <button
              type="button"
              disabled={loading}
              onClick={() => quickDemoLogin("arjun@twiggy.in")}
              className="rounded-lg border border-orange-200 bg-white px-2.5 py-2 text-left text-xs hover:border-orange-400"
            >
              <div className="font-semibold text-zinc-900">Arjun (BLR)</div>
              <div className="text-zinc-600">Veg · No Peanut</div>
            </button>
            <button
              type="button"
              disabled={loading}
              onClick={() => quickDemoLogin("meera@twiggy.in")}
              className="rounded-lg border border-orange-200 bg-white px-2.5 py-2 text-left text-xs hover:border-orange-400"
            >
              <div className="font-semibold text-zinc-900">Meera (MUM)</div>
              <div className="text-zinc-600">Jain · No Dairy</div>
            </button>
            <button
              type="button"
              disabled={loading}
              onClick={() => quickDemoLogin("kabir@twiggy.in")}
              className="rounded-lg border border-orange-200 bg-white px-2.5 py-2 text-left text-xs hover:border-orange-400"
            >
              <div className="font-semibold text-zinc-900">Kabir (CHN)</div>
              <div className="text-zinc-600">Non-Veg · No Shellfish</div>
            </button>
          </div>
        </div>

        <div className="mt-4 flex gap-2 rounded-lg bg-zinc-100 p-1">
          <button
            type="button"
            onClick={() => setTab("login")}
            className={`flex-1 rounded-md py-1.5 text-sm font-medium ${
              tab === "login" ? "bg-white text-zinc-900 shadow-xs" : "text-zinc-600"
            }`}
          >
            Log In
          </button>
          <button
            type="button"
            onClick={() => setTab("signup")}
            className={`flex-1 rounded-md py-1.5 text-sm font-medium ${
              tab === "signup" ? "bg-white text-zinc-900 shadow-xs" : "text-zinc-600"
            }`}
          >
            Create Account
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-4 space-y-3">
          {tab === "signup" && (
            <div>
              <label className="block text-xs font-medium text-zinc-700">Full Name</label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Raj Kumar"
                className="mt-1 w-full rounded-lg border border-zinc-300 px-3 py-2 text-sm focus:border-orange-500 focus:outline-none"
              />
            </div>
          )}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-medium text-zinc-700">Email</label>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                className="mt-1 w-full rounded-lg border border-zinc-300 px-3 py-2 text-sm focus:border-orange-500 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-zinc-700">Password</label>
              <input
                type="password"
                required
                minLength={6}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Min 6 characters"
                className="mt-1 w-full rounded-lg border border-zinc-300 px-3 py-2 text-sm focus:border-orange-500 focus:outline-none"
              />
            </div>
          </div>

          {tab === "signup" && (
            <>
              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label className="block text-xs font-medium text-zinc-700">City</label>
                  <select
                    value={city}
                    onChange={(e) => setCity(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-zinc-300 px-2 py-2 text-sm focus:border-orange-500 focus:outline-none"
                  >
                    {SUPPORTED_CITIES.map((c) => (
                      <option key={c.city} value={c.city}>
                        {c.city}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-zinc-700">Diet</label>
                  <select
                    value={diet}
                    onChange={(e) => setDiet(e.target.value as DietType)}
                    className="mt-1 w-full rounded-lg border border-zinc-300 px-2 py-2 text-sm focus:border-orange-500 focus:outline-none"
                  >
                    <option value="veg">Veg</option>
                    <option value="jain">Jain</option>
                    <option value="eggetarian">Eggetarian</option>
                    <option value="nonveg">Non-Veg</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-zinc-700">Budget (₹)</label>
                  <input
                    type="number"
                    min={100}
                    max={10000}
                    value={budget}
                    onChange={(e) => setBudget(Number(e.target.value))}
                    className="mt-1 w-full rounded-lg border border-zinc-300 px-2 py-2 text-sm focus:border-orange-500 focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-zinc-700">Allergens to block</label>
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {ALL_ALLERGENS.map((a) => {
                    const active = allergens.includes(a);
                    return (
                      <button
                        type="button"
                        key={a}
                        onClick={() => toggleAllergen(a)}
                        className={`rounded-full border px-2.5 py-1 text-xs font-medium transition ${
                          active
                            ? "border-red-500 bg-red-50 text-red-700"
                            : "border-zinc-200 bg-zinc-50 text-zinc-700 hover:bg-zinc-100"
                        }`}
                      >
                        {a.replace("_", " ")}
                      </button>
                    );
                  })}
                </div>
              </div>
            </>
          )}

          {error && (
            <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-orange-500 px-4 py-2.5 text-sm font-semibold text-white hover:bg-orange-600 disabled:opacity-60"
          >
            <UserCheck className="h-4 w-4" />
            {loading ? "Please wait..." : tab === "login" ? "Log In" : "Create Account"}
          </button>
        </form>
      </div>
    </div>
  );
}

interface ProfileModalProps {
  open: boolean;
  user: PublicUser | null;
  onClose: () => void;
  onSaved: () => void;
}

export function ProfileModal({ open, user, onClose, onSaved }: ProfileModalProps) {
  const [name, setName] = useState(user?.name || "");
  const [city, setCity] = useState(user?.city || "Bengaluru");
  const [address, setAddress] = useState(user?.address || "");
  const [diet, setDiet] = useState<DietType>(user?.diet || "veg");
  const [allergens, setAllergens] = useState<string[]>(user?.allergens || []);
  const [budget, setBudget] = useState(user?.budget || 500);
  const [saving, setSaving] = useState(false);

  React.useEffect(() => {
    if (user) {
      setName(user.name);
      setCity(user.city);
      setAddress(user.address);
      setDiet(user.diet);
      setAllergens(user.allergens);
      setBudget(user.budget);
    }
  }, [user, open]);

  if (!open || !user) return null;

  const toggleAllergen = (a: string) => {
    setAllergens((prev) => (prev.includes(a) ? prev.filter((x) => x !== a) : [...prev, a]));
  };

  async function saveProfile(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await fetch("/api/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name,
          city,
          address,
          diet,
          allergens,
          budget: Number(budget) || 500,
        }),
      });
      if (res.ok) {
        onSaved();
        onClose();
      }
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs">
      <div className="w-full max-w-lg rounded-2xl border border-zinc-200 bg-white p-6 shadow-2xl">
        <div className="flex items-center justify-between border-b border-zinc-100 pb-3">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-5 w-5 text-emerald-600" />
            <h2 className="text-lg font-bold text-zinc-900">Safety & Delivery Profile</h2>
          </div>
          <button
            onClick={onClose}
            aria-label="Close modal"
            className="rounded-lg p-1.5 text-zinc-500 hover:bg-zinc-100"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={saveProfile} className="mt-4 space-y-3">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-medium text-zinc-700">Name</label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="mt-1 w-full rounded-lg border border-zinc-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-zinc-700">City</label>
              <select
                value={city}
                onChange={(e) => {
                  const next = e.target.value;
                  setCity(next);
                  const found = SUPPORTED_CITIES.find((c) => c.city === next);
                  if (found) setAddress(found.defaultAddress);
                }}
                className="mt-1 w-full rounded-lg border border-zinc-300 px-3 py-2 text-sm"
              >
                {SUPPORTED_CITIES.map((c) => (
                  <option key={c.city} value={c.city}>
                    {c.city}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-zinc-700">Delivery Address</label>
            <input
              type="text"
              required
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              className="mt-1 w-full rounded-lg border border-zinc-300 px-3 py-2 text-sm"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-zinc-700">Diet Guardrail</label>
              <select
                value={diet}
                onChange={(e) => setDiet(e.target.value as DietType)}
                className="mt-1 w-full rounded-lg border border-zinc-300 px-3 py-2 text-sm"
              >
                <option value="veg">Veg (Pure Vegetarian)</option>
                <option value="jain">Jain (Strict Jain-Friendly)</option>
                <option value="eggetarian">Eggetarian</option>
                <option value="nonveg">Non-Veg</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-zinc-700">Default Budget (₹)</label>
              <input
                type="number"
                min={100}
                max={10000}
                value={budget}
                onChange={(e) => setBudget(Number(e.target.value))}
                className="mt-1 w-full rounded-lg border border-zinc-300 px-3 py-2 text-sm"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-zinc-700">
              Allergens (Hard-blocked in MCP & API code)
            </label>
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {ALL_ALLERGENS.map((a) => {
                const active = allergens.includes(a);
                return (
                  <button
                    type="button"
                    key={a}
                    onClick={() => toggleAllergen(a)}
                    className={`rounded-full border px-2.5 py-1 text-xs font-medium transition ${
                      active
                        ? "border-red-500 bg-red-50 text-red-700"
                        : "border-zinc-200 bg-zinc-50 text-zinc-700 hover:bg-zinc-100"
                    }`}
                  >
                    {a.replace("_", " ")}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-zinc-300 px-4 py-2 text-sm font-medium text-zinc-700 hover:bg-zinc-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="rounded-xl bg-orange-500 px-4 py-2 text-sm font-semibold text-white hover:bg-orange-600 disabled:opacity-60"
            >
              {saving ? "Saving..." : "Save Profile"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

interface McpModalProps {
  open: boolean;
  token: string | null;
  onClose: () => void;
}

export function McpConnectModal({ open, token, onClose }: McpModalProps) {
  const [copied, setCopied] = useState<string | null>(null);
  if (!open) return null;

  const origin = typeof window !== "undefined" ? window.location.origin : "http://localhost:3000";
  const mcpUrl = `${origin}/mcp`;

  const clientConfig = JSON.stringify(
    {
      mcpServers: {
        "twiggy-genie": {
          url: mcpUrl,
          headers: {
            Authorization: `Bearer ${token || "<YOUR_BEARER_TOKEN>"}`,
          },
        },
      },
    },
    null,
    2
  );

  const copyText = async (label: string, value: string) => {
    await navigator.clipboard.writeText(value);
    setCopied(label);
    setTimeout(() => setCopied(null), 1800);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs">
      <div className="w-full max-w-xl rounded-2xl border border-zinc-200 bg-white p-6 shadow-2xl">
        <div className="flex items-center justify-between border-b border-zinc-100 pb-3">
          <div className="flex items-center gap-2">
            <KeyRound className="h-5 w-5 text-orange-500" />
            <h2 className="text-lg font-bold text-zinc-900">Connect Any AI Assistant via MCP</h2>
          </div>
          <button
            onClick={onClose}
            aria-label="Close modal"
            className="rounded-lg p-1.5 text-zinc-500 hover:bg-zinc-100"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="mt-4 space-y-4 text-sm text-zinc-700">
          <div>
            <div className="text-xs font-semibold uppercase tracking-wide text-zinc-500">
              Remote Streamable HTTP Endpoint
            </div>
            <div className="mt-1 flex items-center justify-between rounded-lg border border-zinc-200 bg-zinc-50 px-3 py-2 font-mono text-xs">
              <span className="truncate">{mcpUrl}</span>
              <button
                onClick={() => copyText("url", mcpUrl)}
                className="ml-2 flex items-center gap-1 rounded-md bg-white px-2 py-1 text-zinc-700 shadow-xs hover:bg-zinc-100"
              >
                {copied === "url" ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                Copy
              </button>
            </div>
          </div>

          <div>
            <div className="text-xs font-semibold uppercase tracking-wide text-zinc-500">
              Your User Bearer Token
            </div>
            <div className="mt-1 flex items-center justify-between rounded-lg border border-zinc-200 bg-zinc-50 px-3 py-2 font-mono text-xs">
              <span className="truncate">{token || "Sign in to view your personal MCP bearer token"}</span>
              {token && (
                <button
                  onClick={() => copyText("token", token)}
                  className="ml-2 flex items-center gap-1 rounded-md bg-white px-2 py-1 text-zinc-700 shadow-xs hover:bg-zinc-100"
                >
                  {copied === "token" ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                  Copy
                </button>
              )}
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wide text-zinc-500">
                Cursor / MCP Inspector Config
              </span>
              <button
                onClick={() => copyText("cfg", clientConfig)}
                className="flex items-center gap-1 text-xs font-medium text-orange-600 hover:underline"
              >
                {copied === "cfg" ? "Copied!" : "Copy JSON"}
              </button>
            </div>
            <pre className="mt-1 overflow-x-auto rounded-lg bg-zinc-900 p-3 text-xs text-zinc-100">
              {clientConfig}
            </pre>
          </div>

          <div className="rounded-xl border border-zinc-200 bg-zinc-50 p-3 text-xs text-zinc-600">
            <strong>Exposed MCP Tools (8):</strong>{" "}
            <code>search_restaurants</code>, <code>get_menu</code>, <code>add_to_cart</code>,{" "}
            <code>view_cart</code>, <code>preview_order</code>, <code>place_order</code>,{" "}
            <code>track_order</code>, <code>cancel_order</code>.
          </div>
        </div>
      </div>
    </div>
  );
}
