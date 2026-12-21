"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import {
  ArrowLeft,
  Check,
  Copy,
  Flame,
  Plus,
  ShoppingBag,
  Sparkles,
  Users,
} from "lucide-react";

interface GroupDish {
  id: string;
  name: string;
  veg_type: "veg" | "egg" | "nonveg";
  jain_friendly: boolean;
  spice_level: number;
  allergens: string[];
  price: number;
  prep_minutes: number;
  rating: number;
  safe_for_host?: boolean;
  host_safety_note?: string | null;
}

interface GroupData {
  code: string;
  hostName: string;
  hostDiet?: string;
  hostAllergens?: string[];
  city: string;
  restaurantId: string | null;
  restaurantName: string | null;
  items: Array<{
    dishId: string;
    name: string;
    price: number;
    quantity: number;
    addedBy: string;
  }>;
  total: number;
  item_count: number;
  menu: GroupDish[];
}

export default function GroupOrderPage() {
  const params = useParams<{ code: string }>();
  const code = params?.code || "";
  const [group, setGroup] = useState<GroupData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [friendName, setFriendName] = useState("");
  const [copied, setCopied] = useState(false);
  const [addingId, setAddingId] = useState<string | null>(null);

  const loadGroup = useCallback(async () => {
    if (!code) return;
    const res = await fetch(`/api/group/${code}`, { cache: "no-store" });
    const data = await res.json();
    if (!res.ok) {
      setError(data.message || "Group order not found");
      return;
    }
    setGroup(data);
  }, [code]);

  useEffect(() => {
    loadGroup();
    if (!code) return;
    const es = new EventSource(`/api/group/${code}/stream`);
    es.addEventListener("group_update", (evt) => {
      try {
        setGroup(JSON.parse((evt as MessageEvent).data));
      } catch {
        // ignore parse errors
      }
    });
    es.onerror = () => {
      es.close();
    };
    const fallbackTimer = setInterval(loadGroup, 8000);
    return () => {
      es.close();
      clearInterval(fallbackTimer);
    };
  }, [code, loadGroup]);

  async function addDish(dishId: string) {
    const name = friendName.trim() || "Friend";
    setAddingId(dishId);
    try {
      const res = await fetch(`/api/group/${code}/items`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ dish_id: dishId, quantity: 1, added_by: name }),
      });
      if (res.ok) {
        setGroup(await res.json());
      }
    } finally {
      setAddingId(null);
    }
  }

  async function copyLink() {
    await navigator.clipboard.writeText(window.location.href);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  }

  return (
    <div className="min-h-screen bg-[#faf9f6] text-zinc-900">
      <header className="border-b border-zinc-200 bg-white">
        <div className="mx-auto flex max-w-5xl items-center justify-between px-4 py-3">
          <div className="flex items-center gap-3">
            <Link
              href="/"
              className="flex items-center gap-1 rounded-lg border border-zinc-200 px-2.5 py-1.5 text-xs font-medium text-zinc-700 hover:bg-zinc-50"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Back to Genie
            </Link>
            <div className="flex items-center gap-2">
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-orange-500 text-white">
                <Sparkles className="h-4 w-4" />
              </div>
              <div>
                <h1 className="text-sm font-bold">Twiggy Group Order</h1>
                <p className="font-mono text-[11px] text-zinc-500">{code}</p>
              </div>
            </div>
          </div>

          <button
            onClick={copyLink}
            className="flex items-center gap-1.5 rounded-full border border-orange-200 bg-orange-50 px-3 py-1.5 text-xs font-semibold text-orange-700 hover:bg-orange-100"
          >
            {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
            {copied ? "Link Copied!" : "Share Invite Link"}
          </button>
        </div>
      </header>

      <main className="mx-auto max-w-5xl px-4 py-6">
        {error ? (
          <div className="rounded-2xl border border-red-200 bg-red-50 p-6 text-center text-sm text-red-700">
            {error}
          </div>
        ) : !group ? (
          <div className="rounded-2xl border border-zinc-200 bg-white p-10 text-center text-sm text-zinc-500">
            Loading group order...
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            <div className="space-y-4 lg:col-span-8">
              <div className="rounded-2xl border border-zinc-200 bg-white p-4 shadow-xs">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="text-lg font-bold text-zinc-900">
                      {group.restaurantName} ({group.city})
                    </h2>
                    <p className="text-xs text-zinc-500">
                      Hosted by <strong>{group.hostName}</strong> · Add your dishes below; host will verify safety guardrails and place the order.
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <Users className="h-4 w-4 text-orange-500" />
                    <input
                      type="text"
                      value={friendName}
                      onChange={(e) => setFriendName(e.target.value)}
                      placeholder="Your name (e.g. Rohan)"
                      className="rounded-lg border border-zinc-300 px-3 py-1.5 text-xs focus:border-orange-500 focus:outline-none"
                    />
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {group.menu.map((dish) => (
                  <div
                    key={dish.id}
                    className="flex flex-col justify-between rounded-xl border border-zinc-200 bg-white p-3.5 shadow-xs"
                  >
                    <div>
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span
                              className={`inline-block rounded px-1.5 py-0.5 text-[10px] font-bold uppercase ${
                                dish.veg_type === "veg"
                                  ? "bg-emerald-100 text-emerald-800"
                                  : dish.veg_type === "egg"
                                  ? "bg-amber-100 text-amber-800"
                                  : "bg-red-100 text-red-800"
                              }`}
                            >
                              {dish.veg_type}
                              {dish.jain_friendly ? " · JAIN" : ""}
                            </span>
                            {dish.safe_for_host === false && (
                              <span
                                title={dish.host_safety_note || "Blocked by host safety profile"}
                                className="inline-block rounded bg-rose-100 px-1.5 py-0.5 text-[10px] font-semibold text-rose-700"
                              >
                                Blocked for Host
                              </span>
                            )}
                          </div>
                          <h3 className="mt-1 text-sm font-semibold">{dish.name}</h3>
                        </div>
                        <span className="text-sm font-bold">₹{dish.price}</span>
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-zinc-500">
                        <span className="flex items-center gap-0.5">
                          <Flame className="h-3 w-3 text-orange-500" />
                          {dish.spice_level}/5
                        </span>
                        <span>· {dish.prep_minutes}m prep</span>
                        <span>· ★ {dish.rating}</span>
                        {dish.allergens.length > 0 && (
                          <span>· Allergens: {dish.allergens.join(", ")}</span>
                        )}
                      </div>
                    </div>

                    <button
                      onClick={() => addDish(dish.id)}
                      disabled={addingId === dish.id}
                      className="mt-3 flex w-full items-center justify-center gap-1 rounded-lg bg-zinc-900 py-1.5 text-xs font-semibold text-white hover:bg-orange-500 disabled:opacity-50"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      {addingId === dish.id ? "Adding..." : "Add to Group Bag"}
                    </button>
                  </div>
                ))}
              </div>
            </div>

            <aside className="lg:col-span-4">
              <div className="sticky top-6 rounded-2xl border border-zinc-200 bg-white p-4 shadow-xs">
                <div className="flex items-center gap-2 border-b border-zinc-100 pb-3">
                  <ShoppingBag className="h-4 w-4 text-orange-500" />
                  <h2 className="text-sm font-bold">
                    Group Bag ({group.item_count}{" "}
                    {group.item_count === 1 ? "item" : "items"})
                  </h2>
                </div>

                {group.items.length === 0 ? (
                  <p className="py-6 text-center text-xs text-zinc-500">
                    No items yet — enter your name and pick a dish!
                  </p>
                ) : (
                  <div className="mt-3 space-y-2">
                    {group.items.map((item, idx) => (
                      <div
                        key={`${item.dishId}-${item.addedBy}-${idx}`}
                        className="flex items-center justify-between rounded-lg bg-zinc-50 px-3 py-2 text-xs"
                      >
                        <div>
                          <div className="font-semibold text-zinc-900">
                            {item.quantity}x {item.name}
                          </div>
                          <div className="text-[11px] text-zinc-500">Added by {item.addedBy}</div>
                        </div>
                        <div className="font-bold">₹{item.price * item.quantity}</div>
                      </div>
                    ))}
                    <div className="flex justify-between border-t border-zinc-100 pt-2.5 text-sm font-bold">
                      <span>Group Subtotal</span>
                      <span>₹{group.total}</span>
                    </div>
                  </div>
                )}
              </div>
            </aside>
          </div>
        )}
      </main>
    </div>
  );
}
