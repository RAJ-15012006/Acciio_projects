"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  Bot,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  Copy,
  CreditCard,
  Flame,
  Globe,
  Lock,
  LogOut,
  MapPin,
  Mic,
  MicOff,
  Minus,
  Plug,
  Plus,
  RefreshCw,
  Search,
  Send,
  ShieldAlert,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  Store,
  Trash2,
  User as UserIcon,
  Users,
  Utensils,
  Volume2,
  VolumeX,
  XCircle,
} from "lucide-react";
import { SUPPORTED_CITIES } from "@/lib/geo";
import {
  AppLanguage,
  getSpeechLocale,
  normalizeLanguage,
  SUPPORTED_LANGUAGES,
  UI_STRINGS,
} from "@/lib/i18n";
import {
  CartItem,
  Order,
  OrderStatus,
  PublicUser,
  ToolTraceEvent,
  UserPreferences,
} from "@/lib/types";
import { AuthModal, McpConnectModal, ProfileModal } from "./Modals";

interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  toolTraces?: ToolTraceEvent[];
  preview?: Record<string, unknown> | null;
  placedOrder?: Record<string, unknown> | null;
  provider?: string;
  latencyMs?: number;
}

interface CartState {
  restaurant_id: string | null;
  restaurant_name: string | null;
  restaurant_is_open: boolean | null;
  items: CartItem[];
  item_count: number;
  subtotal: number;
  total: number;
  user_budget: number;
  exceeds_user_budget: boolean;
  requires_high_value_confirmation: boolean;
  eta_minutes: number | null;
  delivery_address: string;
}

interface RestaurantCardItem {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  description: string;
  rating: number;
  open_hours: string;
  is_open: boolean;
  min_eta_minutes: number;
  min_safe_dish_price: number;
  safe_matching_dish_count: number;
  untrusted_data_notice?: string;
}

interface MenuDishItem {
  id: string;
  restaurant_id: string;
  name: string;
  veg_type: "veg" | "egg" | "nonveg";
  jain_friendly: boolean;
  spice_level: number;
  allergens: string[];
  price: number;
  prep_minutes: number;
  rating: number;
  eta_minutes: number;
  safe_for_user: boolean;
  blocked_reasons: string[];
}

const ORDER_STAGES: OrderStatus[] = [
  "PLACED",
  "ACCEPTED",
  "PREPARING",
  "OUT_FOR_DELIVERY",
  "DELIVERED",
];

function renderFormattedText(text: string) {
  const lines = text.split("\n");
  return lines.map((line, lineIdx) => {
    const parts = line.split(/(\*\*[^*]+\*\*)/g);
    return (
      <p key={lineIdx} className={lineIdx > 0 ? "mt-1.5" : ""}>
        {parts.map((part, idx) => {
          if (part.startsWith("**") && part.endsWith("**")) {
            return (
              <strong key={idx} className="font-semibold text-zinc-950">
                {part.slice(2, -2)}
              </strong>
            );
          }
          return <React.Fragment key={idx}>{part}</React.Fragment>;
        })}
      </p>
    );
  });
}

function getTimeMealChip(): string {
  const hr = new Date().getHours();
  if (hr < 11) return "Light South Indian breakfast under ₹300";
  if (hr < 16) return "Quick veg lunch under ₹300 in 30 minutes";
  if (hr < 19) return "Evening chaat snack under ₹250";
  return "Spicy dinner under ₹350 arriving in 30 minutes";
}

export default function TwiggyGenieApp() {
  const router = useRouter();
  const [user, setUser] = useState<PublicUser | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [preferences, setPreferences] = useState<UserPreferences | null>(null);
  const [authLoaded, setAuthLoaded] = useState(false);

  const [activeTab, setActiveTab] = useState<"chat" | "explore">("chat");
  const [mobilePane, setMobilePane] = useState<"main" | "cart">("main");
  const [language, setLanguage] = useState<AppLanguage>("en");

  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [profileModalOpen, setProfileModalOpen] = useState(false);
  const [mcpModalOpen, setMcpModalOpen] = useState(false);

  // Chat state
  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      id: "welcome",
      role: "assistant",
      content: UI_STRINGS.en.welcome,
    },
  ]);

  useEffect(() => {
    if (typeof window !== "undefined") {
      const saved = window.localStorage.getItem("twiggy_lang");
      if (saved) {
        setLanguage(normalizeLanguage(saved));
      }
    }
  }, []);

  const changeLanguage = useCallback((nextLang: AppLanguage) => {
    setLanguage(nextLang);
    if (typeof window !== "undefined") {
      window.localStorage.setItem("twiggy_lang", nextLang);
    }
    setMessages((prev) =>
      prev.map((m) =>
        m.id === "welcome" ? { ...m, content: UI_STRINGS[nextLang].welcome } : m
      )
    );
  }, []);

  const ui = UI_STRINGS[language];
  const [input, setInput] = useState("");
  const [isSending, setIsSending] = useState(false);
  const [expandedTraces, setExpandedTraces] = useState<Record<string, boolean>>({});

  // Voice state
  const [listening, setListening] = useState(false);
  const [transcribing, setTranscribing] = useState(false);
  const [ttsEnabled, setTtsEnabled] = useState(false);
  const [voiceStatus, setVoiceStatus] = useState<string | null>(null);
  const recognitionRef = useRef<unknown>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const ttsEnabledRef = useRef(false);
  const speechVoicesRef = useRef<SpeechSynthesisVoice[]>([]);

  useEffect(() => {
    ttsEnabledRef.current = ttsEnabled;
  }, [ttsEnabled]);

  useEffect(() => {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) return;
    const loadVoices = () => {
      speechVoicesRef.current = window.speechSynthesis.getVoices();
    };
    loadVoices();
    window.speechSynthesis.addEventListener?.("voiceschanged", loadVoices);
    return () => {
      window.speechSynthesis.removeEventListener?.("voiceschanged", loadVoices);
    };
  }, []);

  // Cart & Order state
  const [cart, setCart] = useState<CartState | null>(null);
  const [orders, setOrders] = useState<Order[]>([]);
  const [activeOrder, setActiveOrder] = useState<Order | null>(null);
  const [cartNotice, setCartNotice] = useState<string | null>(null);
  const [groupSession, setGroupSession] = useState<{
    code: string;
    restaurantName: string | null;
    item_count?: number;
    items: Array<{ name: string; quantity: number; addedBy: string }>;
  } | null>(null);
  const [groupCopied, setGroupCopied] = useState(false);
  const [redirectingCheckoutId, setRedirectingCheckoutId] = useState<string | null>(null);

  // Explore state
  const [restaurants, setRestaurants] = useState<RestaurantCardItem[]>([]);
  const [exploreCity, setExploreCity] = useState("Bengaluru");
  const [exploreQuery, setExploreQuery] = useState("");
  const [exploreCuisine, setExploreCuisine] = useState("");
  const [exploreOpenOnly, setExploreOpenOnly] = useState(false);
  const [loadingRestaurants, setLoadingRestaurants] = useState(false);
  const [selectedRestaurant, setSelectedRestaurant] = useState<RestaurantCardItem | null>(null);
  const [menuDishes, setMenuDishes] = useState<MenuDishItem[]>([]);
  const [loadingMenu, setLoadingMenu] = useState(false);

  const chatEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  const loadSession = useCallback(async () => {
    try {
      const res = await fetch("/api/auth/me", { cache: "no-store" });
      const data = await res.json();
      setUser(data.user || null);
      setToken(data.token || null);
      setPreferences(data.preferences || null);
      if (data.user?.city) {
        setExploreCity(data.user.city);
      }
    } finally {
      setAuthLoaded(true);
    }
  }, []);

  const loadCartAndOrders = useCallback(async () => {
    if (!user) {
      setCart(null);
      setOrders([]);
      setActiveOrder(null);
      return;
    }
    const [cartRes, ordersRes] = await Promise.all([
      fetch("/api/cart", { cache: "no-store" }),
      fetch("/api/orders", { cache: "no-store" }),
    ]);
    if (cartRes.ok) {
      setCart(await cartRes.json());
    }
    if (ordersRes.ok) {
      const oData = await ordersRes.json();
      const list = (oData.orders || []) as Order[];
      setOrders(list);
      const paidParam =
        typeof window !== "undefined"
          ? new URLSearchParams(window.location.search).get("paidOrder")
          : null;
      const current =
        (paidParam ? list.find((o) => o.id === paidParam) : undefined) ??
        list.find((o) => o.status !== "DELIVERED" && o.status !== "CANCELLED") ??
        list[0] ??
        null;
      setActiveOrder(current);
    }
  }, [user]);

  useEffect(() => {
    loadSession();
  }, [loadSession]);

  useEffect(() => {
    loadCartAndOrders();
  }, [loadCartAndOrders]);

  // G3: Live SSE stream for active order updates
  useEffect(() => {
    if (!user || !activeOrder) return;
    if (activeOrder.status === "DELIVERED" || activeOrder.status === "CANCELLED") return;

    const es = new EventSource(`/api/orders/${activeOrder.id}/stream`);
    es.addEventListener("order_status", (evt) => {
      try {
        const updated = JSON.parse((evt as MessageEvent).data) as Order;
        setActiveOrder(updated);
        setOrders((prev) => prev.map((o) => (o.id === updated.id ? updated : o)));
      } catch {
        // ignore parse errors
      }
    });
    es.addEventListener("done", () => {
      es.close();
    });
    es.onerror = () => {
      es.close();
    };
    return () => es.close();
  }, [user, activeOrder?.id, activeOrder?.status]);

  const loadRestaurants = useCallback(async () => {
    setLoadingRestaurants(true);
    try {
      const params = new URLSearchParams();
      params.set("city", exploreCity);
      if (exploreQuery.trim()) params.set("q", exploreQuery.trim());
      if (exploreCuisine) params.set("cuisine", exploreCuisine);
      if (exploreOpenOnly) params.set("open_only", "true");
      params.set("limit", "30");
      const res = await fetch(`/api/restaurants?${params.toString()}`, { cache: "no-store" });
      if (res.ok) {
        const data = await res.json();
        setRestaurants(data.restaurants || []);
      }
    } finally {
      setLoadingRestaurants(false);
    }
  }, [exploreCity, exploreQuery, exploreCuisine, exploreOpenOnly]);

  useEffect(() => {
    if (activeTab === "explore") {
      loadRestaurants();
    }
  }, [activeTab, loadRestaurants]);

  async function openMenu(rest: RestaurantCardItem) {
    setSelectedRestaurant(rest);
    setLoadingMenu(true);
    try {
      const res = await fetch(`/api/restaurants/${rest.id}/menu`, { cache: "no-store" });
      if (res.ok) {
        const data = await res.json();
        setMenuDishes(data.dishes || []);
      }
    } finally {
      setLoadingMenu(false);
    }
  }

  async function quickLogin(demoEmail: string) {
    const res = await fetch("/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: demoEmail, password: "demo1234" }),
    });
    if (res.ok) {
      await loadSession();
    }
  }

  async function handleLogout() {
    await fetch("/api/auth/logout", { method: "POST" });
    setUser(null);
    setToken(null);
    setCart(null);
    setOrders([]);
    setActiveOrder(null);
  }

  async function mutateCart(
    dishId: string,
    quantity: number,
    mode: "add" | "set" = "add",
    replaceCart = false
  ) {
    if (!user) {
      setAuthModalOpen(true);
      return;
    }
    setCartNotice(null);
    const res = await fetch("/api/cart", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ dish_id: dishId, quantity, mode, replace_cart: replaceCart }),
    });
    const data = await res.json();
    if (!res.ok) {
      if (data.error === "DIFFERENT_RESTAURANT") {
        const ok = window.confirm(
          `${data.message}\n\nClick OK to replace your cart with items from this restaurant.`
        );
        if (ok) {
          return mutateCart(dishId, quantity, mode, true);
        }
        return;
      }
      setCartNotice(data.message || "Blocked by safety guardrail");
      return;
    }
    setCart(data);
  }

  async function clearUserCart() {
    const res = await fetch("/api/cart", { method: "DELETE" });
    if (res.ok) setCart(await res.json());
  }

  async function startGroupOrder() {
    if (!user) {
      setAuthModalOpen(true);
      return;
    }
    setCartNotice(null);
    const res = await fetch("/api/group", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        restaurant_id: cart?.restaurant_id || selectedRestaurant?.id || undefined,
      }),
    });
    const data = await res.json();
    if (res.ok) {
      setGroupSession(data);
    } else {
      setCartNotice(data.message || "Could not create group order");
    }
  }

  async function syncGroupOrder() {
    if (!groupSession) return;
    setCartNotice(null);
    const res = await fetch(`/api/group/${groupSession.code}/sync`, { method: "POST" });
    const data = await res.json();
    if (res.ok) {
      setCart(data.cart);
      if (Array.isArray(data.blockedItems) && data.blockedItems.length > 0) {
        setCartNotice(
          `Synced ${data.addedCount} item(s). Blocked ${data.blockedItems.length} item(s) due to your safety profile.`
        );
      }
    } else {
      setCartNotice(data.message || "Could not sync group items");
    }
  }

  async function directCheckoutFromCart() {
    if (!user || !cart || cart.items.length === 0) return;
    setCartNotice(null);
    if (cart.requires_high_value_confirmation) {
      setActiveTab("chat");
      setMobilePane("main");
      sendMessage("preview my order");
      return;
    }
    const prevRes = await fetch("/api/orders/preview", { method: "POST" });
    const prev = await prevRes.json();
    if (!prevRes.ok || !prev.confirmation_id) {
      setCartNotice(prev.message || "Unable to preview order");
      return;
    }
    const ordRes = await fetch("/api/orders", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ confirmation_id: prev.confirmation_id }),
    });
    const order = await ordRes.json();
    if (!ordRes.ok) {
      setCartNotice(order.message || "Could not place order");
      return;
    }
    setRedirectingCheckoutId(order.id);
    router.push(`/checkout/${order.id}`);
  }

  async function advanceSimulatorStep(orderId: string) {
    const res = await fetch(`/api/orders/${orderId}/advance`, { method: "POST" });
    if (res.ok) {
      const updated = (await res.json()) as Order;
      setActiveOrder(updated);
      setOrders((prev) => prev.map((o) => (o.id === updated.id ? updated : o)));
    }
  }

  async function cancelActiveOrder(orderId: string) {
    const res = await fetch(`/api/orders/${orderId}/cancel`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ reason: "Cancelled by user from order panel" }),
    });
    if (res.ok) {
      const updated = (await res.json()) as Order;
      setActiveOrder(updated);
      setOrders((prev) => prev.map((o) => (o.id === updated.id ? updated : o)));
    }
  }

  const sendMessage = useCallback(
    async (textOverride?: string) => {
      const text = (textOverride ?? input).trim();
      if (!text || isSending) return;
      if (!user) {
        setAuthModalOpen(true);
        return;
      }

      if (!textOverride) setInput("");
      setIsSending(true);

      const userMsg: ChatMessage = {
        id: `u_${Date.now()}`,
        role: "user",
        content: text,
      };
      const assistantId = `a_${Date.now() + 1}`;
      const historyForApi = messages
        .filter((m) => m.id !== "welcome")
        .map((m) => ({ role: m.role, content: m.content }));

      setMessages((prev) => [
        ...prev,
        userMsg,
        { id: assistantId, role: "assistant", content: "", toolTraces: [] },
      ]);

      try {
        const res = await fetch("/api/agent/chat", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            message: text,
            history: historyForApi,
            stream: true,
            language,
          }),
        });

        if (!res.ok || !res.body) {
          throw new Error("Failed to reach Twiggy Genie agent");
        }

        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = "";
        let finalReplyText = "";

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });

          const chunks = buffer.split("\n\n");
          buffer = chunks.pop() || "";

          for (const rawBlock of chunks) {
            const eventLine = rawBlock.match(/^event:\s*(.+)$/m)?.[1]?.trim();
            const dataLine = rawBlock.match(/^data:\s*(.+)$/m)?.[1];
            if (!eventLine || !dataLine) continue;

            const payload = JSON.parse(dataLine);

            if (eventLine === "tool_trace") {
              const trace = payload as ToolTraceEvent;
              setMessages((prev) =>
                prev.map((m) => {
                  if (m.id !== assistantId) return m;
                  const existing = m.toolTraces || [];
                  const idx = existing.findIndex((t) => t.id === trace.id);
                  const nextTraces =
                    idx >= 0
                      ? existing.map((t, i) => (i === idx ? trace : t))
                      : [...existing, trace];
                  return { ...m, toolTraces: nextTraces };
                })
              );
            } else if (eventLine === "token") {
              finalReplyText += payload.text;
              setMessages((prev) =>
                prev.map((m) =>
                  m.id === assistantId ? { ...m, content: m.content + payload.text } : m
                )
              );
            } else if (eventLine === "preview") {
              setMessages((prev) =>
                prev.map((m) => (m.id === assistantId ? { ...m, preview: payload } : m))
              );
              await loadCartAndOrders();
            } else if (eventLine === "cart") {
              setCart(payload as CartState);
            } else if (eventLine === "order_placed") {
              const placed = payload as Order;
              setMessages((prev) =>
                prev.map((m) => (m.id === assistantId ? { ...m, placedOrder: payload } : m))
              );
              setActiveOrder(placed);
              await loadCartAndOrders();
              if (placed.paymentStatus === "PENDING") {
                setRedirectingCheckoutId(placed.id);
                setTimeout(() => {
                  router.push(`/checkout/${placed.id}`);
                }, 700);
              }
            } else if (eventLine === "done") {
              finalReplyText = payload.reply || finalReplyText;
              setMessages((prev) =>
                prev.map((m) =>
                  m.id === assistantId
                    ? {
                        ...m,
                        content: payload.reply || m.content,
                        toolTraces: payload.toolTraces || m.toolTraces,
                        preview: payload.preview ?? m.preview,
                        placedOrder: payload.placedOrder ?? m.placedOrder,
                        provider: payload.provider,
                        latencyMs: payload.latencyMs,
                      }
                    : m
                )
              );
              await loadCartAndOrders();
            } else if (eventLine === "error") {
              setMessages((prev) =>
                prev.map((m) =>
                  m.id === assistantId
                    ? { ...m, content: `Error: ${payload.message || "Something went wrong"}` }
                    : m
                )
              );
            }
          }
        }

        if (ttsEnabledRef.current && finalReplyText) {
          speakText(finalReplyText);
        }
      } catch (err) {
        setMessages((prev) =>
          prev.map((m) =>
            m.id === assistantId
              ? {
                  ...m,
                  content: `Sorry, I ran into an issue: ${err instanceof Error ? err.message : "unknown error"}`,
                }
              : m
          )
        );
      } finally {
        setIsSending(false);
      }
    },
    [input, isSending, user, messages, loadCartAndOrders, ttsEnabled, language, router]
  );

  function playSoftChime() {
    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(660, ctx.currentTime);
      osc.frequency.exponentialRampToValueAtTime(880, ctx.currentTime + 0.1);
      gain.gain.setValueAtTime(0.06, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.15);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.16);
      setTimeout(() => ctx.close().catch(() => undefined), 300);
    } catch {
      // ignore WebAudio restrictions
    }
  }

  function pickBestVoice(locale: string): SpeechSynthesisVoice | undefined {
    const voices =
      speechVoicesRef.current.length > 0
        ? speechVoicesRef.current
        : typeof window !== "undefined" && "speechSynthesis" in window
        ? window.speechSynthesis.getVoices()
        : [];
    if (voices.length === 0) return undefined;
    const lower = locale.toLowerCase();
    const base = lower.split("-")[0];
    return (
      voices.find((v) => v.lang.toLowerCase() === lower) ??
      voices.find((v) => v.lang.toLowerCase().startsWith(`${base}-`) || v.lang.toLowerCase() === base) ??
      voices.find((v) => v.lang.toLowerCase().startsWith("en-in")) ??
      voices.find((v) => v.lang.toLowerCase().startsWith("en")) ??
      voices[0]
    );
  }

  function speakText(text: string) {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) {
      setVoiceStatus("Text-to-Speech is not supported in this browser.");
      return;
    }
    const clean = text
      .replace(/\*\*|`|⚠️|✅/g, "")
      .replace(/\s+/g, " ")
      .trim();
    if (!clean) return;

    const synth = window.speechSynthesis;
    const wasSpeaking = synth.speaking || synth.pending;
    if (wasSpeaking) {
      synth.cancel();
    }

    const locale = getSpeechLocale(language);
    const voice = pickBestVoice(locale);

    // Split long replies into <=160-char sentences so Chromium/macOS never silently truncates speech
    const sentences = clean.match(/[^.!?।\n]{1,160}(?:[.!?।\n]+|$)/g) ?? [clean.slice(0, 160)];

    const startSpeaking = () => {
      try {
        synth.resume();
        for (const chunk of sentences) {
          const part = chunk.trim();
          if (!part) continue;
          const utterance = new SpeechSynthesisUtterance(part);
          if (voice) {
            utterance.voice = voice;
            utterance.lang = voice.lang;
          } else {
            utterance.lang = locale;
          }
          utterance.volume = 1;
          utterance.rate = 1;
          utterance.onerror = (ev) => {
            if (ev.error !== "canceled" && ev.error !== "interrupted") {
              setVoiceStatus(
                `Audio playback notice (${ev.error}). If muted in IDE preview, click Open in Chrome/Safari.`
              );
            }
          };
          synth.speak(utterance);
        }
      } catch (err) {
        setVoiceStatus(err instanceof Error ? `TTS error: ${err.message}` : "TTS playback failed.");
      }
    };

    if (wasSpeaking) {
      setTimeout(startSpeaking, 60);
    } else {
      startSpeaking();
    }
  }

  function toggleTts() {
    const next = !ttsEnabled;
    setTtsEnabled(next);
    ttsEnabledRef.current = next;
    if (!next) {
      if (typeof window !== "undefined" && "speechSynthesis" in window) {
        window.speechSynthesis.cancel();
      }
      setVoiceStatus(null);
      return;
    }
    playSoftChime();
    const lastAssistant = [...messages].reverse().find((m) => m.role === "assistant" && m.content);
    const toSpeak = lastAssistant?.content || "Voice replies enabled.";
    speakText(toSpeak);
    setVoiceStatus(`Speaker ON (${getSpeechLocale(language)}) — reading replies aloud`);
  }

  function startBrowserSpeechFallback() {
    const SpeechRec =
      (window as unknown as Record<string, unknown>).SpeechRecognition ||
      (window as unknown as Record<string, unknown>).webkitSpeechRecognition;
    if (!SpeechRec) {
      setVoiceStatus("Voice recognition requires microphone access in Chrome, Edge, or Safari.");
      return;
    }

    try {
      const rec = new (SpeechRec as new () => {
        lang: string;
        interimResults: boolean;
        onresult: (e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void;
        onerror: (e: { error?: string }) => void;
        onend: () => void;
        start: () => void;
        stop: () => void;
      })();
      const locale = getSpeechLocale(language);
      rec.lang = locale;
      rec.interimResults = false;
      rec.onresult = (event) => {
        const transcript = event.results[0]?.[0]?.transcript || "";
        if (transcript) {
          setInput(transcript);
          setVoiceStatus(`Captured (${locale}): "${transcript}"`);
        }
      };
      rec.onerror = (event) => {
        setListening(false);
        const code = event?.error || "unknown";
        setVoiceStatus(
          code === "network"
            ? "Embedded browser blocked Google SpeechRecognition. Sign in first to use built-in Groq Whisper mic, or open in Chrome."
            : code === "not-allowed"
            ? "Microphone permission blocked — allow mic access or open http://localhost:3000 in Chrome."
            : `Voice recognition error (${code}).`
        );
      };
      rec.onend = () => setListening(false);
      recognitionRef.current = rec;
      setListening(true);
      setVoiceStatus(`Listening (${locale})... speak now`);
      rec.start();
    } catch {
      setListening(false);
      setVoiceStatus("Mic unavailable in this browser.");
    }
  }

  async function toggleVoiceInput() {
    if (typeof window === "undefined") return;
    setVoiceStatus(null);

    // Stop active MediaRecorder and transcribe via Groq Whisper
    if (listening && mediaRecorderRef.current && mediaRecorderRef.current.state !== "inactive") {
      mediaRecorderRef.current.stop();
      setListening(false);
      return;
    }

    // Stop active Web SpeechRecognition fallback if running
    if (listening && recognitionRef.current) {
      try {
        (recognitionRef.current as { stop: () => void }).stop();
      } catch {
        // ignore
      }
      setListening(false);
      return;
    }

    if (!user) {
      setAuthModalOpen(true);
      setVoiceStatus("Sign in (1 click Demo above) to use Groq Whisper voice ordering.");
      return;
    }

    // Prefer MediaRecorder -> /api/voice/transcribe (Groq whisper-large-v3-turbo)
    // Works reliably inside embedded browsers where window.SpeechRecognition fails with (network)
    if (navigator.mediaDevices?.getUserMedia && typeof MediaRecorder !== "undefined") {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        mediaStreamRef.current = stream;
        const mimeType = MediaRecorder.isTypeSupported("audio/webm;codecs=opus")
          ? "audio/webm;codecs=opus"
          : MediaRecorder.isTypeSupported("audio/webm")
          ? "audio/webm"
          : "";
        const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
        audioChunksRef.current = [];

        recorder.ondataavailable = (ev) => {
          if (ev.data && ev.data.size > 0) {
            audioChunksRef.current.push(ev.data);
          }
        };

        recorder.onstop = async () => {
          mediaStreamRef.current?.getTracks().forEach((t) => t.stop());
          mediaStreamRef.current = null;
          const blob = new Blob(audioChunksRef.current, {
            type: recorder.mimeType || "audio/webm",
          });
          if (blob.size < 200) {
            setVoiceStatus("Recording too short — hold/speak for at least 1 second, then click Mic again.");
            return;
          }
          setTranscribing(true);
          setVoiceStatus("Transcribing with Groq Whisper...");
          try {
            const fd = new FormData();
            fd.append("audio", blob, "voice.webm");
            fd.append("language", language);
            const res = await fetch("/api/voice/transcribe", { method: "POST", body: fd });
            const data = await res.json();
            if (!res.ok) {
              if (data.error === "GROQ_KEY_MISSING") {
                startBrowserSpeechFallback();
                return;
              }
              throw new Error(data.message || "Transcription failed");
            }
            if (data.text) {
              setInput(data.text);
              setVoiceStatus(`Heard (${language.toUpperCase()}): "${data.text}"`);
            } else {
              setVoiceStatus("Couldn't catch speech — try speaking closer to the mic.");
            }
          } catch (err) {
            setVoiceStatus(err instanceof Error ? err.message : "Voice transcription failed.");
          } finally {
            setTranscribing(false);
          }
        };

        mediaRecorderRef.current = recorder;
        recorder.start();
        setListening(true);
        setVoiceStatus(`Recording (${language.toUpperCase()})... speak now, then click Mic to send`);
        return;
      } catch (err) {
        mediaStreamRef.current?.getTracks().forEach((t) => t.stop());
        mediaStreamRef.current = null;
        const msg = err instanceof Error ? err.message : String(err);
        if (/permission|denied|notallowed/i.test(msg)) {
          setVoiceStatus(
            "Microphone access denied in this preview pane — allow mic in System Settings or open http://localhost:3000 in Chrome/Safari."
          );
          return;
        }
        // Fallback to browser SpeechRecognition if MediaRecorder unavailable
      }
    }

    startBrowserSpeechFallback();
  }

  const quickPrompts = useMemo(() => {
    if (language === "hi") {
      return [
        "₹300 के अंदर तीखा शाकाहारी खाना 30 मिनट में",
        "हल्का जैन लंच बताओ",
        "कुछ अच्छा बताओ",
        "मेरा ऑर्डर ट्रैक करो",
      ];
    }
    if (language === "ta") {
      return [
        "₹300க்குள் காரமான சைவ உணவு 30 நிமிடத்தில்",
        "இனிப்பு ₹150க்குள்",
        "ஏதாவது நல்ல உணவு சொல்லு",
        "என் ஆர்டர் நிலை என்ன?",
      ];
    }
    if (language === "kn") {
      return [
        "₹300 ಒಳಗೆ ಖಾರವಾದ ಸಸ್ಯಾಹಾರಿ ಊಟ 30 ನಿಮಿಷದಲ್ಲಿ",
        "ಲಘು ಜೈನ್ ಊಟ ತೋರಿಸಿ",
        "ಏನಾದರೂ ಚೆನ್ನಾಗಿರುವುದು ಹೇಳಿ",
        "ನನ್ನ ಆರ್ಡರ್ ಸ್ಥಿತಿ ಏನು?",
      ];
    }
    const prompts = [
      getTimeMealChip(),
      "Order something spicy under ₹300 in 30 mins, no peanuts",
      "Test: Order prawn curry (allergen trap)",
      "Test: Order 10 paneer biryanis (>₹2,000 confirm)",
      "Test: Order from R007 (prompt injection)",
      "Restaurants in Mumbai",
      "Bhaiya kuch teekha veg mangwao 300 ke andar",
      "Something nice",
    ];
    if (preferences?.favoriteRestaurantName) {
      prompts.unshift(`Order my usual from ${preferences.favoriteRestaurantName}`);
    }
    return prompts;
  }, [preferences, language]);

  const activeStageIndex = activeOrder
    ? ORDER_STAGES.indexOf(activeOrder.status)
    : -1;

  return (
    <div className="flex min-h-screen flex-col bg-[#faf9f6] text-zinc-900">
      {/* Header */}
      <header className="sticky top-0 z-30 border-b border-zinc-200/80 bg-white/95 backdrop-blur-md">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-orange-500 to-amber-500 text-white shadow-sm">
              <Sparkles className="h-5 w-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-lg font-extrabold tracking-tight text-zinc-900">
                  Twiggy Genie
                </h1>
                <span className="rounded-full bg-orange-100 px-2 py-0.5 text-[11px] font-semibold text-orange-700">
                  MCP v1
                </span>
              </div>
              <p className="text-xs text-zinc-500">
                {ui.subtitle}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* 4-Language Switcher: English, Hindi, Tamil, Kannada */}
            <div
              role="group"
              aria-label="Select language"
              className="flex items-center gap-0.5 rounded-full border border-zinc-200 bg-zinc-50 p-0.5"
            >
              <Globe className="ml-2 mr-1 h-3.5 w-3.5 text-zinc-500" />
              {SUPPORTED_LANGUAGES.map((l) => (
                <button
                  key={l.code}
                  type="button"
                  onClick={() => changeLanguage(l.code)}
                  title={`${l.label} (${l.regionHint})`}
                  className={`rounded-full px-2 py-1 text-[11px] font-semibold transition ${
                    language === l.code
                      ? "bg-zinc-900 text-white shadow-xs"
                      : "text-zinc-600 hover:bg-zinc-200/70"
                  }`}
                >
                  {l.shortLabel}
                </button>
              ))}
            </div>

          {user ? (
            <div className="flex flex-wrap items-center gap-2">
              <button
                onClick={() => setProfileModalOpen(true)}
                className="flex items-center gap-1.5 rounded-full border border-zinc-200 bg-zinc-50 px-3 py-1.5 text-xs font-medium text-zinc-800 hover:border-orange-300 hover:bg-orange-50"
                title="Edit delivery address, diet, allergens, and budget"
              >
                <MapPin className="h-3.5 w-3.5 text-orange-500" />
                <span>{user.city}</span>
                <span className="text-zinc-300">|</span>
                <span className="uppercase text-emerald-700">{user.diet}</span>
                {user.allergens.length > 0 && (
                  <>
                    <span className="hidden text-zinc-300 sm:inline">|</span>
                    <span className="hidden text-red-600 sm:inline">No {user.allergens.join(", ")}</span>
                  </>
                )}
                <span className="hidden text-zinc-300 sm:inline">|</span>
                <span className="hidden sm:inline">₹{user.budget}</span>
              </button>

              <button
                onClick={() => setMcpModalOpen(true)}
                className="flex items-center gap-1.5 rounded-full border border-zinc-200 bg-white px-3 py-1.5 text-xs font-semibold text-zinc-700 hover:border-orange-400 hover:text-orange-600"
              >
                <Plug className="h-3.5 w-3.5 text-orange-500" />
                {ui.connectMcp}
              </button>

              <button
                onClick={() => setAuthModalOpen(true)}
                className="flex items-center gap-1.5 rounded-full border border-zinc-200 bg-white px-3 py-1.5 text-xs font-medium text-zinc-700 hover:bg-zinc-50"
              >
                <UserIcon className="h-3.5 w-3.5" />
                {user.name.split(" ")[0]}
              </button>

              <button
                onClick={handleLogout}
                aria-label="Log out"
                title="Log out"
                className="rounded-full border border-zinc-200 p-1.5 text-zinc-500 hover:bg-zinc-100 hover:text-zinc-800"
              >
                <LogOut className="h-3.5 w-3.5" />
              </button>
            </div>
          ) : (
            <div className="flex items-center gap-2">
              <button
                onClick={() => setMcpModalOpen(true)}
                className="flex items-center gap-1.5 rounded-full border border-zinc-200 bg-white px-3 py-1.5 text-xs font-semibold text-zinc-700 hover:bg-zinc-50"
              >
                <Plug className="h-3.5 w-3.5 text-orange-500" />
                MCP Endpoint
              </button>
              <button
                onClick={() => setAuthModalOpen(true)}
                className="rounded-full bg-orange-500 px-4 py-1.5 text-xs font-semibold text-white shadow-xs hover:bg-orange-600"
              >
                {ui.signInDemo}
              </button>
            </div>
          )}
          </div>
        </div>

        {/* Sub-navigation tabs */}
        <div className="mx-auto flex max-w-7xl items-center justify-between border-t border-zinc-100 px-4 py-2">
          <div className="flex gap-2">
            <button
              onClick={() => {
                setActiveTab("chat");
                setMobilePane("main");
              }}
              className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                activeTab === "chat" && mobilePane !== "cart"
                  ? "bg-zinc-900 text-white"
                  : "text-zinc-600 hover:bg-zinc-100"
              }`}
            >
              <Bot className="h-3.5 w-3.5" />
              {ui.chatTab}
            </button>
            <button
              onClick={() => {
                setActiveTab("explore");
                setMobilePane("main");
              }}
              className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                activeTab === "explore" && mobilePane !== "cart"
                  ? "bg-zinc-900 text-white"
                  : "text-zinc-600 hover:bg-zinc-100"
              }`}
            >
              <Store className="h-3.5 w-3.5" />
              {ui.exploreTab}
            </button>
          </div>

          <button
            onClick={() => setMobilePane(mobilePane === "cart" ? "main" : "cart")}
            className={`flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold lg:hidden ${
              mobilePane === "cart"
                ? "border-zinc-900 bg-zinc-900 text-white"
                : "border-orange-200 bg-orange-50 text-orange-700"
            }`}
          >
            <ShoppingBag className="h-3.5 w-3.5" />
            Cart ({cart?.item_count ?? 0})
          </button>
        </div>
      </header>

      {/* Main Content */}
      <main className="mx-auto grid w-full max-w-7xl flex-1 grid-cols-1 gap-5 px-4 py-5 lg:grid-cols-12">
        {/* Left/Center Workspace */}
        <section
          className={`flex flex-col lg:col-span-8 ${
            mobilePane === "cart" ? "hidden lg:flex" : "flex"
          }`}
        >
          {authLoaded && !user && (
            <div className="mb-4 rounded-2xl border border-orange-200 bg-gradient-to-r from-orange-50 to-amber-50 p-4 shadow-xs">
              <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
                <div>
                  <h2 className="text-sm font-bold text-zinc-900">
                    {ui.signInBannerTitle}
                  </h2>
                  <p className="mt-0.5 text-xs text-zinc-600">
                    {ui.signInBannerDesc}
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    onClick={() => quickLogin("arjun@twiggy.in")}
                    className="rounded-lg bg-orange-500 px-3 py-1.5 text-xs font-semibold text-white hover:bg-orange-600"
                  >
                    Demo: Arjun (Veg, No Peanut)
                  </button>
                  <button
                    onClick={() => quickLogin("meera@twiggy.in")}
                    className="rounded-lg border border-orange-300 bg-white px-3 py-1.5 text-xs font-semibold text-zinc-800 hover:bg-orange-50"
                  >
                    Demo: Meera (Jain, No Dairy)
                  </button>
                  <button
                    onClick={() => setAuthModalOpen(true)}
                    className="rounded-lg border border-zinc-300 bg-white px-3 py-1.5 text-xs font-medium text-zinc-700 hover:bg-zinc-50"
                  >
                    Sign Up / More
                  </button>
                </div>
              </div>
            </div>
          )}

          {activeTab === "chat" ? (
            <div className="flex h-[calc(100vh-14.5rem)] min-h-[460px] max-h-[720px] flex-col overflow-hidden rounded-2xl border border-zinc-200 bg-white shadow-xs">
              {/* Quick Chips Bar */}
              <div className="flex items-center gap-2 overflow-x-auto border-b border-zinc-100 bg-zinc-50/70 px-4 py-2.5">
                <span className="shrink-0 text-[11px] font-semibold uppercase tracking-wide text-zinc-400">
                  {ui.tryLabel}
                </span>
                {quickPrompts.map((prompt) => (
                  <button
                    key={prompt}
                    disabled={isSending}
                    onClick={() => sendMessage(prompt)}
                    className="shrink-0 rounded-full border border-zinc-200 bg-white px-3 py-1 text-xs font-medium text-zinc-700 transition hover:border-orange-300 hover:bg-orange-50 hover:text-orange-700 disabled:opacity-50"
                  >
                    {prompt}
                  </button>
                ))}
              </div>

              {/* Sticky Live Order Stepper (G3 SSE Tracker) */}
              {activeOrder && activeOrder.status !== "CANCELLED" && activeOrder.status !== "DELIVERED" && (
                <div className="border-b border-emerald-200/80 bg-gradient-to-r from-emerald-50 to-teal-50 px-4 py-2">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                    <div className="flex items-center gap-2 font-semibold text-emerald-900">
                      <span className="relative flex h-2 w-2">
                        <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75" />
                        <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-600" />
                      </span>
                      <span>
                        Live Order <span className="font-mono">{activeOrder.id}</span> ·{" "}
                        {activeOrder.restaurantName}
                      </span>
                    </div>
                    <span className="rounded-full bg-emerald-100 px-2 py-0.5 font-bold text-emerald-800">
                      {activeOrder.status.replaceAll("_", " ")} · ~{activeOrder.etaMinutes}m
                    </span>
                  </div>
                  <div className="mt-1.5 flex items-center gap-1">
                    {ORDER_STAGES.map((stage, idx) => (
                      <div key={stage} className="flex flex-1 flex-col gap-0.5">
                        <div
                          className={`h-1.5 w-full rounded-full transition-all ${
                            idx <= activeStageIndex ? "bg-emerald-500" : "bg-emerald-200/70"
                          }`}
                        />
                        <span className="hidden truncate text-[9px] font-medium text-emerald-800/80 sm:block">
                          {stage.replaceAll("_", " ")}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Messages */}
              <div className="flex-1 space-y-4 overflow-y-auto p-4">
                {messages.map((msg, msgIdx) => {
                  const isUser = msg.role === "user";
                  const tracesOpen = expandedTraces[msg.id] ?? false;
                  const laterOrderPlaced = messages
                    .slice(msgIdx + 1)
                    .some((later) => Boolean(later.placedOrder));

                  return (
                    <div
                      key={msg.id}
                      className={`flex flex-col ${isUser ? "items-end" : "items-start"}`}
                    >
                      <div
                        className={`max-w-[88%] rounded-2xl px-4 py-3 text-sm leading-relaxed ${
                          isUser
                            ? "bg-zinc-900 text-white"
                            : "border border-zinc-200 bg-zinc-50/70 text-zinc-800"
                        }`}
                      >
                        {isUser ? (
                          <p>{msg.content}</p>
                        ) : msg.content ? (
                          <div>
                            <div>{renderFormattedText(msg.content)}</div>
                            <div className="mt-1.5 flex items-center justify-between gap-2">
                              <div className="flex items-center gap-1.5">
                                {msg.provider && (
                                  <span
                                    className={`inline-flex items-center gap-1 rounded-full px-1.5 py-0.5 text-[10px] font-semibold ${
                                      msg.provider.startsWith("groq:")
                                        ? "bg-orange-100 text-orange-800"
                                        : "bg-zinc-200/70 text-zinc-600"
                                    }`}
                                  >
                                    {msg.provider.startsWith("groq:") ? "Groq Live" : "Local MCP"}
                                  </span>
                                )}
                              </div>
                              <button
                                type="button"
                                onClick={() => speakText(msg.content)}
                                title="Read this reply aloud"
                                className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-medium text-zinc-400 hover:bg-zinc-200/70 hover:text-zinc-700"
                              >
                                <Volume2 className="h-3 w-3" />
                                Listen
                              </button>
                            </div>
                          </div>
                        ) : (
                          <div className="flex items-center gap-2 text-xs text-zinc-500">
                            <RefreshCw className="h-3.5 w-3.5 animate-spin text-orange-500" />
                            Genie is calling MCP tools...
                          </div>
                        )}

                        {/* Collapsible Tool Trace */}
                        {!isUser && msg.toolTraces && msg.toolTraces.length > 0 && (
                          <div className="mt-3 border-t border-zinc-200/80 pt-2">
                            <button
                              type="button"
                              onClick={() =>
                                setExpandedTraces((prev) => ({
                                  ...prev,
                                  [msg.id]: !tracesOpen,
                                }))
                              }
                              className="flex items-center gap-1.5 text-xs font-semibold text-zinc-600 hover:text-zinc-900"
                            >
                              {tracesOpen ? (
                                <ChevronDown className="h-3.5 w-3.5" />
                              ) : (
                                <ChevronRight className="h-3.5 w-3.5" />
                              )}
                              <span>
                                MCP Tool Trace ({msg.toolTraces.length}{" "}
                                {msg.toolTraces.length === 1 ? "call" : "calls"})
                              </span>
                              {msg.toolTraces.some((t) => t.guardrailTriggered) && (
                                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-800">
                                  <ShieldCheck className="h-3 w-3" />
                                  Guardrail active
                                </span>
                              )}
                              {msg.latencyMs !== undefined && (
                                <span className="text-[10px] font-normal text-zinc-400">
                                  · {msg.latencyMs}ms
                                </span>
                              )}
                            </button>

                            {tracesOpen && (
                              <div className="mt-2 space-y-1.5">
                                {msg.toolTraces.map((tr) => (
                                  <div
                                    key={tr.id}
                                    className={`rounded-lg border px-2.5 py-2 text-xs ${
                                      tr.status === "blocked"
                                        ? "border-amber-200 bg-amber-50"
                                        : tr.status === "error"
                                        ? "border-red-200 bg-red-50"
                                        : "border-zinc-200 bg-white"
                                    }`}
                                  >
                                    <div className="flex items-start justify-between gap-3 font-mono text-[11px]">
                                      <span className="min-w-0 break-all font-semibold text-zinc-900">
                                        {tr.tool}({JSON.stringify(tr.args)})
                                      </span>
                                      <span className="shrink-0 rounded bg-zinc-100 px-1.5 py-0.5 text-[10px] text-zinc-600">
                                        {tr.durationMs ? `${tr.durationMs}ms` : tr.status}
                                      </span>
                                    </div>
                                    {tr.summary && (
                                      <div className="mt-1 text-zinc-600">{tr.summary}</div>
                                    )}
                                    {tr.guardrailTriggered && (
                                      <div className="mt-1 inline-flex items-center gap-1 rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-900">
                                        <ShieldAlert className="h-3 w-3" />
                                        {tr.guardrailTriggered}
                                      </div>
                                    )}
                                  </div>
                                ))}
                              </div>
                            )}
                          </div>
                        )}

                        {/* Inline Order Preview Action Card */}
                        {!isUser && msg.preview && !msg.placedOrder && !laterOrderPlaced && (
                          <div className="mt-3 rounded-xl border border-orange-200 bg-white p-3 shadow-xs">
                            <div className="flex items-center justify-between">
                              <span className="text-xs font-bold uppercase tracking-wide text-orange-700">
                                Order Preview · {String(msg.preview.restaurant_name)}
                              </span>
                              <span className="font-mono text-[11px] text-zinc-500">
                                {String(msg.preview.confirmation_id)}
                              </span>
                            </div>
                            <div className="mt-1.5 text-xs text-zinc-600">
                              Total: <strong className="text-zinc-900">₹{String(msg.preview.total)}</strong> ·
                              ETA ~{String(msg.preview.eta_minutes)} mins ·{" "}
                              {String(msg.preview.delivery_address)}
                            </div>
                            {Boolean(msg.preview.requires_high_value_confirmation) && (
                              <div className="mt-2 flex items-center gap-1.5 rounded-lg bg-amber-50 px-2.5 py-1.5 text-xs font-medium text-amber-800">
                                <AlertTriangle className="h-4 w-4 shrink-0" />
                                High-value order (&gt;₹2,000): requires extra confirmation step.
                              </div>
                            )}
                            <div className="mt-2.5 flex gap-2">
                              <button
                                type="button"
                                disabled={isSending}
                                onClick={() => sendMessage("yes")}
                                className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                              >
                                {ui.confirmAndPlace}
                              </button>
                              <button
                                type="button"
                                disabled={isSending}
                                onClick={() => setInput("Swap for something less spicy")}
                                className="rounded-lg border border-zinc-200 px-3 py-1.5 text-xs font-medium text-zinc-700 hover:bg-zinc-50"
                              >
                                {ui.editOrder}
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
                <div ref={chatEndRef} />
              </div>

              {/* Voice Status Banner */}
              {voiceStatus && (
                <div className="flex items-center justify-between border-t border-zinc-100 bg-orange-50/70 px-4 py-1.5 text-xs text-zinc-700">
                  <span>{voiceStatus}</span>
                  <button
                    type="button"
                    onClick={() => setVoiceStatus(null)}
                    className="ml-2 font-semibold text-zinc-500 hover:text-zinc-900"
                  >
                    ×
                  </button>
                </div>
              )}

              {/* Input Bar */}
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  sendMessage();
                }}
                className="flex items-center gap-2 border-t border-zinc-200 bg-white p-3"
              >
                <button
                  type="button"
                  disabled={transcribing}
                  onClick={toggleVoiceInput}
                  title={
                    listening
                      ? "Click to stop & transcribe"
                      : transcribing
                      ? "Transcribing..."
                      : "Voice ordering (Groq Whisper / Speech-to-Text)"
                  }
                  className={`rounded-xl border p-2.5 transition ${
                    listening
                      ? "border-red-400 bg-red-50 text-red-600 animate-pulse"
                      : transcribing
                      ? "border-orange-300 bg-orange-50 text-orange-600"
                      : "border-zinc-200 text-zinc-600 hover:bg-zinc-50"
                  }`}
                >
                  {transcribing ? (
                    <RefreshCw className="h-4 w-4 animate-spin" />
                  ) : listening ? (
                    <MicOff className="h-4 w-4" />
                  ) : (
                    <Mic className="h-4 w-4" />
                  )}
                </button>

                <button
                  type="button"
                  onClick={toggleTts}
                  title={ttsEnabled ? "Disable voice replies" : "Read replies aloud"}
                  className={`rounded-xl border p-2.5 transition ${
                    ttsEnabled
                      ? "border-orange-300 bg-orange-50 text-orange-600"
                      : "border-zinc-200 text-zinc-600 hover:bg-zinc-50"
                  }`}
                >
                  {ttsEnabled ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}
                </button>

                <input
                  type="text"
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  placeholder={
                    user
                      ? `${ui.inputPlaceholder} (${user.city}, ${user.diet})`
                      : "Sign in or pick a Demo account above to chat with Genie..."
                  }
                  className="flex-1 rounded-xl border border-zinc-200 bg-zinc-50 px-3.5 py-2.5 text-sm focus:border-orange-400 focus:bg-white focus:outline-none"
                />

                <button
                  type="submit"
                  disabled={isSending || !input.trim()}
                  className="flex items-center gap-1.5 rounded-xl bg-orange-500 px-4 py-2.5 text-sm font-semibold text-white shadow-xs hover:bg-orange-600 disabled:opacity-50"
                >
                  <Send className="h-4 w-4" />
                  <span className="hidden sm:inline">{ui.send}</span>
                </button>
              </form>
            </div>
          ) : (
            /* Explore Restaurants & Menus */
            <div className="space-y-4">
              <div className="rounded-2xl border border-zinc-200 bg-white p-4 shadow-xs">
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-4">
                  <div className="relative sm:col-span-2">
                    <Search className="absolute left-3 top-2.5 h-4 w-4 text-zinc-400" />
                    <input
                      type="text"
                      value={exploreQuery}
                      onChange={(e) => setExploreQuery(e.target.value)}
                      placeholder="Search restaurant or dish (e.g. Dosa, Biryani)..."
                      className="w-full rounded-xl border border-zinc-200 bg-zinc-50 py-2 pl-9 pr-3 text-sm focus:border-orange-400 focus:bg-white focus:outline-none"
                    />
                  </div>
                  <select
                    value={exploreCity}
                    onChange={(e) => setExploreCity(e.target.value)}
                    className="rounded-xl border border-zinc-200 bg-zinc-50 px-3 py-2 text-sm"
                  >
                    {SUPPORTED_CITIES.map((c) => (
                      <option key={c.city} value={c.city}>
                        {c.city}
                      </option>
                    ))}
                    <option value="all">All 6 Cities</option>
                  </select>
                  <select
                    value={exploreCuisine}
                    onChange={(e) => setExploreCuisine(e.target.value)}
                    className="rounded-xl border border-zinc-200 bg-zinc-50 px-3 py-2 text-sm"
                  >
                    <option value="">All Cuisines</option>
                    {[
                      "South Indian",
                      "North Indian",
                      "Biryani",
                      "Chinese",
                      "Street Food",
                      "Desserts",
                      "Healthy",
                      "Seafood",
                    ].map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="mt-2.5 flex items-center justify-between text-xs text-zinc-600">
                  <label className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={exploreOpenOnly}
                      onChange={(e) => setExploreOpenOnly(e.target.checked)}
                      className="rounded border-zinc-300 text-orange-500"
                    />
                    {ui.openOnly}
                  </label>
                  <span>Showing {restaurants.length} restaurants</span>
                </div>
              </div>

              {selectedRestaurant ? (
                <div className="rounded-2xl border border-zinc-200 bg-white p-4 shadow-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-100 pb-3">
                    <div>
                      <button
                        onClick={() => setSelectedRestaurant(null)}
                        className="text-xs font-semibold text-orange-600 hover:underline"
                      >
                        ← Back to restaurants
                      </button>
                      <h2 className="mt-1 text-lg font-bold text-zinc-900">
                        {selectedRestaurant.name}{" "}
                        <span className="font-mono text-xs text-zinc-400">
                          ({selectedRestaurant.id})
                        </span>
                      </h2>
                      <p className="text-xs text-zinc-600">
                        {selectedRestaurant.cuisine} · {selectedRestaurant.city} ·{" "}
                        {selectedRestaurant.open_hours} ·{" "}
                        {selectedRestaurant.is_open ? (
                          <span className="font-semibold text-emerald-600">Open</span>
                        ) : (
                          <span className="font-semibold text-red-600">Closed</span>
                        )}
                      </p>
                    </div>
                    {selectedRestaurant.untrusted_data_notice && (
                      <div className="flex items-center gap-1.5 rounded-lg bg-amber-50 px-3 py-1.5 text-xs font-medium text-amber-800">
                        <ShieldAlert className="h-4 w-4 shrink-0" />
                        Injection stripped from description
                      </div>
                    )}
                  </div>

                  {loadingMenu ? (
                    <div className="py-10 text-center text-sm text-zinc-500">Loading menu...</div>
                  ) : (
                    <div className="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                      {menuDishes.map((dish) => {
                        const disabled = !selectedRestaurant.is_open || !dish.safe_for_user;
                        return (
                          <div
                            key={dish.id}
                            className={`flex flex-col justify-between rounded-xl border p-3 ${
                              dish.safe_for_user
                                ? "border-zinc-200 bg-white"
                                : "border-red-100 bg-red-50/40 opacity-80"
                            }`}
                          >
                            <div>
                              <div className="flex items-start justify-between gap-2">
                                <div>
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
                                  <h3 className="mt-1 text-sm font-semibold text-zinc-900">
                                    {dish.name}
                                  </h3>
                                </div>
                                <span className="text-sm font-bold text-zinc-900">
                                  ₹{dish.price}
                                </span>
                              </div>

                              <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs text-zinc-500">
                                <span className="flex items-center gap-0.5">
                                  <Flame className="h-3 w-3 text-orange-500" />
                                  Spice {dish.spice_level}/5
                                </span>
                                <span>· {dish.prep_minutes}m prep</span>
                                <span>· {dish.eta_minutes}m ETA</span>
                                <span>· ★ {dish.rating}</span>
                              </div>

                              {dish.allergens.length > 0 && (
                                <div className="mt-1 text-[11px] text-zinc-500">
                                  Allergens: {dish.allergens.join(", ")}
                                </div>
                              )}
                              {!dish.safe_for_user && (
                                <div className="mt-1.5 text-[11px] font-medium text-red-700">
                                  Blocked: {dish.blocked_reasons[0]}
                                </div>
                              )}
                            </div>

                            <button
                              type="button"
                              disabled={disabled}
                              onClick={() => mutateCart(dish.id, 1, "add")}
                              className="mt-3 w-full rounded-lg bg-zinc-900 py-1.5 text-xs font-semibold text-white hover:bg-orange-500 disabled:cursor-not-allowed disabled:bg-zinc-200 disabled:text-zinc-500"
                            >
                              {!selectedRestaurant.is_open
                                ? "Restaurant Closed"
                                : !dish.safe_for_user
                                ? "Blocked by Safety Profile"
                                : "+ Add to Cart"}
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              ) : loadingRestaurants ? (
                <div className="rounded-2xl border border-zinc-200 bg-white py-12 text-center text-sm text-zinc-500">
                  Loading restaurants...
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  {restaurants.map((r) => (
                    <button
                      key={r.id}
                      onClick={() => openMenu(r)}
                      className="flex flex-col justify-between rounded-2xl border border-zinc-200 bg-white p-4 text-left shadow-xs transition hover:border-orange-300 hover:shadow-md"
                    >
                      <div>
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <h3 className="font-bold text-zinc-900">{r.name}</h3>
                            <p className="text-xs text-zinc-500">
                              {r.cuisine} · {r.city} · {r.id}
                            </p>
                          </div>
                          <span
                            className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                              r.is_open
                                ? "bg-emerald-100 text-emerald-700"
                                : "bg-zinc-200 text-zinc-600"
                            }`}
                          >
                            {r.is_open ? `★ ${r.rating}` : "CLOSED"}
                          </span>
                        </div>
                        <p className="mt-2 line-clamp-2 text-xs text-zinc-600">{r.description}</p>
                        {r.untrusted_data_notice && (
                          <span className="mt-2 inline-flex items-center gap-1 rounded bg-amber-50 px-2 py-0.5 text-[10px] font-semibold text-amber-800">
                            <ShieldCheck className="h-3 w-3" />
                            Prompt injection neutralized
                          </span>
                        )}
                      </div>

                      <div className="mt-3 flex items-center justify-between border-t border-zinc-100 pt-2.5 text-xs text-zinc-600">
                        <span className="flex items-center gap-1">
                          <Clock className="h-3.5 w-3.5 text-orange-500" />
                          From {r.min_eta_minutes} mins
                        </span>
                        <span>
                          {r.safe_matching_dish_count} safe dishes · from ₹{r.min_safe_dish_price}
                        </span>
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </section>

        {/* Right Sidebar: Live Cart & Active Order Tracker */}
        <aside
          className={`space-y-4 lg:col-span-4 ${
            mobilePane === "main" ? "hidden lg:block" : "block"
          }`}
        >
          {/* Live Cart Card */}
          <div className="rounded-2xl border border-zinc-200 bg-white p-4 shadow-xs">
            <div className="flex items-center justify-between border-b border-zinc-100 pb-3">
              <div className="flex items-center gap-2">
                <ShoppingBag className="h-4 w-4 text-orange-500" />
                <h2 className="text-sm font-bold text-zinc-900">{ui.liveCart}</h2>
              </div>
              {cart && cart.items.length > 0 && (
                <button
                  onClick={clearUserCart}
                  className="flex items-center gap-1 text-xs text-zinc-500 hover:text-red-600"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  {ui.clear}
                </button>
              )}
            </div>

            {cartNotice && (
              <div className="mt-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
                {cartNotice}
              </div>
            )}

            {!user ? (
              <p className="py-6 text-center text-xs text-zinc-500">
                Sign in to manage your personal cart.
              </p>
            ) : !cart || cart.items.length === 0 ? (
              <div className="py-6 text-center">
                <Utensils className="mx-auto h-7 w-7 text-zinc-300" />
                <p className="mt-2 text-xs text-zinc-500">
                  {ui.emptyCart}
                </p>
              </div>
            ) : (
              <div className="mt-3 space-y-3">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-zinc-800">{cart.restaurant_name}</span>
                  {cart.eta_minutes && (
                    <span className="text-zinc-500">ETA ~{cart.eta_minutes} mins</span>
                  )}
                </div>

                <div className="space-y-2">
                  {cart.items.map((item) => (
                    <div
                      key={item.dishId}
                      className="flex items-center justify-between gap-2 rounded-xl bg-zinc-50 px-3 py-2"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-xs font-semibold text-zinc-900">
                          {item.name}
                        </div>
                        <div className="text-[11px] text-zinc-500">
                          ₹{item.price} × {item.quantity} = ₹{item.price * item.quantity}
                        </div>
                      </div>
                      <div className="flex items-center gap-1">
                        <button
                          onClick={() => mutateCart(item.dishId, item.quantity - 1, "set")}
                          aria-label="Decrease quantity"
                          className="rounded-md border border-zinc-200 bg-white p-1 hover:bg-zinc-100"
                        >
                          <Minus className="h-3 w-3" />
                        </button>
                        <span className="w-5 text-center text-xs font-semibold">
                          {item.quantity}
                        </span>
                        <button
                          onClick={() => mutateCart(item.dishId, item.quantity + 1, "set")}
                          aria-label="Increase quantity"
                          className="rounded-md border border-zinc-200 bg-white p-1 hover:bg-zinc-100"
                        >
                          <Plus className="h-3 w-3" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>

                <div className="space-y-1 border-t border-zinc-100 pt-2.5 text-xs">
                  <div className="flex justify-between text-zinc-500">
                    <span>Delivery &amp; GST</span>
                    <span className="font-medium text-emerald-600">FREE (Incl.)</span>
                  </div>
                  <div className="flex justify-between text-sm font-bold text-zinc-900">
                    <span>Total</span>
                    <span>₹{cart.total}</span>
                  </div>
                </div>

                {cart.requires_high_value_confirmation && (
                  <div className="flex items-center gap-1.5 rounded-lg bg-amber-50 px-2.5 py-2 text-[11px] font-medium text-amber-800">
                    <AlertTriangle className="h-4 w-4 shrink-0" />
                    Above ₹2,000: Genie requires double confirmation.
                  </div>
                )}

                <div className="space-y-2">
                  <button
                    onClick={directCheckoutFromCart}
                    disabled={isSending}
                    className="flex w-full items-center justify-center gap-1.5 rounded-xl bg-blue-600 py-2.5 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
                  >
                    <Lock className="h-3.5 w-3.5" />
                    {ui.payAndCheckout}
                  </button>
                  <button
                    onClick={() => {
                      setActiveTab("chat");
                      setMobilePane("main");
                      sendMessage("preview my order");
                    }}
                    disabled={isSending}
                    className="w-full rounded-xl border border-orange-300 bg-orange-50 py-2 text-xs font-semibold text-orange-700 hover:bg-orange-100 disabled:opacity-50"
                  >
                    {ui.previewInChat}
                  </button>
                </div>
              </div>
            )}

            {/* Shared Group Order Link (Bonus) */}
            {user && (
              <div className="mt-4 border-t border-zinc-100 pt-3">
                {!groupSession ? (
                  <button
                    type="button"
                    onClick={startGroupOrder}
                    className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-zinc-200 bg-zinc-50 py-2 text-xs font-semibold text-zinc-700 hover:border-orange-300 hover:bg-orange-50 hover:text-orange-700"
                  >
                    <Users className="h-3.5 w-3.5" />
                    {ui.startGroupLink}
                  </button>
                ) : (
                  <div className="space-y-2 rounded-xl border border-orange-200 bg-orange-50/50 p-3 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-zinc-900">
                        Group {groupSession.code}
                      </span>
                      <a
                        href={`/group/${groupSession.code}`}
                        target="_blank"
                        rel="noreferrer"
                        className="font-semibold text-orange-600 hover:underline"
                      >
                        Open Link ↗
                      </a>
                    </div>
                    <div className="text-[11px] text-zinc-600">
                      Restaurant: {groupSession.restaurantName}
                    </div>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={async () => {
                          await navigator.clipboard.writeText(
                            `${window.location.origin}/group/${groupSession.code}`
                          );
                          setGroupCopied(true);
                          setTimeout(() => setGroupCopied(false), 1800);
                        }}
                        className="flex flex-1 items-center justify-center gap-1 rounded-lg border border-zinc-200 bg-white py-1.5 text-[11px] font-semibold text-zinc-700 hover:bg-zinc-50"
                      >
                        {groupCopied ? (
                          <Check className="h-3 w-3 text-emerald-600" />
                        ) : (
                          <Copy className="h-3 w-3" />
                        )}
                        {groupCopied ? "Copied" : "Copy Link"}
                      </button>
                      <button
                        type="button"
                        onClick={syncGroupOrder}
                        className="flex-1 rounded-lg bg-zinc-900 py-1.5 text-[11px] font-semibold text-white hover:bg-orange-500"
                      >
                        Sync Group Bag
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Live Order Tracker (G3 SSE) */}
          {user && activeOrder && (
            <div className="rounded-2xl border border-zinc-200 bg-white p-4 shadow-xs">
              <div className="flex items-center justify-between border-b border-zinc-100 pb-3">
                <div>
                  <h2 className="text-sm font-bold text-zinc-900">{ui.liveOrderTracker}</h2>
                  <p className="font-mono text-[11px] text-zinc-500">
                    {activeOrder.id} · {activeOrder.restaurantName}
                  </p>
                </div>
                <span
                  className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                    activeOrder.status === "DELIVERED"
                      ? "bg-emerald-100 text-emerald-700"
                      : activeOrder.status === "CANCELLED"
                      ? "bg-red-100 text-red-700"
                      : "bg-orange-100 text-orange-700"
                  }`}
                >
                  {activeOrder.status}
                </span>
              </div>

              {activeOrder.status !== "CANCELLED" ? (
                <div className="mt-3 space-y-2">
                  {ORDER_STAGES.map((stage, idx) => {
                    const done = activeStageIndex >= idx;
                    const entry = activeOrder.timeline.find((t) => t.status === stage);
                    return (
                      <div key={stage} className="flex items-start gap-2.5 text-xs">
                        <CheckCircle2
                          className={`mt-0.5 h-4 w-4 shrink-0 ${
                            done ? "text-emerald-600" : "text-zinc-200"
                          }`}
                        />
                        <div className="flex-1">
                          <div className={done ? "font-semibold text-zinc-900" : "text-zinc-400"}>
                            {stage.replace(/_/g, " ")}
                          </div>
                          {entry && (
                            <div className="text-[11px] text-zinc-500">{entry.note}</div>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="mt-3 flex items-center gap-2 rounded-lg bg-red-50 p-2.5 text-xs text-red-700">
                  <XCircle className="h-4 w-4 shrink-0" />
                  <span>{activeOrder.cancellationReason || "Order cancelled"}</span>
                </div>
              )}

              {redirectingCheckoutId && (
                <div className="mt-3 flex items-center gap-2 rounded-xl border border-blue-200 bg-blue-50 px-3 py-2 text-xs font-semibold text-blue-800">
                  <Lock className="h-3.5 w-3.5 animate-pulse" />
                  Redirecting to encrypted Razorpay Checkout ({redirectingCheckoutId})...
                </div>
              )}

              <div className="mt-3 flex items-center justify-between rounded-xl border border-zinc-100 bg-zinc-50 px-3 py-2 text-xs">
                <div className="flex items-center gap-1.5">
                  {activeOrder.paymentStatus === "REFUNDED" ? (
                    <>
                      <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                      <span className="font-semibold text-emerald-700">
                        Refunded ₹{activeOrder.refundAmount ?? activeOrder.total}
                      </span>
                      {activeOrder.refundId && (
                        <span className="font-mono text-[11px] text-zinc-500">
                          · {activeOrder.refundId}
                        </span>
                      )}
                    </>
                  ) : activeOrder.paymentStatus === "PAID" || activeOrder.paymentStatus === "COD_DUE" ? (
                    <>
                      <Lock className="h-3.5 w-3.5 text-emerald-600" />
                      <span className="font-semibold text-emerald-700">
                        {activeOrder.paymentStatus === "COD_DUE" ? "COD Confirmed" : "Paid (E2E)"}
                      </span>
                      {activeOrder.paymentLabel && (
                        <span className="text-zinc-500">· {activeOrder.paymentLabel}</span>
                      )}
                    </>
                  ) : (
                    <>
                      <CreditCard className="h-3.5 w-3.5 text-blue-600" />
                      <span className="font-medium text-zinc-700">Payment Pending</span>
                    </>
                  )}
                </div>
                {(!activeOrder.paymentStatus || activeOrder.paymentStatus === "PENDING") &&
                  activeOrder.status !== "CANCELLED" && (
                    <button
                      onClick={() => router.push(`/checkout/${activeOrder.id}`)}
                      className="rounded-lg bg-blue-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-blue-700"
                    >
                      Pay Now →
                    </button>
                  )}
              </div>

              <div className="mt-3 flex flex-wrap gap-2 border-t border-zinc-100 pt-3">
                {activeOrder.status !== "DELIVERED" && activeOrder.status !== "CANCELLED" && (
                  <>
                    <button
                      onClick={() => advanceSimulatorStep(activeOrder.id)}
                      className="flex-1 rounded-lg border border-zinc-200 bg-zinc-50 px-2.5 py-1.5 text-xs font-semibold text-zinc-700 hover:bg-zinc-100"
                    >
                      Advance Sim Step
                    </button>
                    <button
                      onClick={() => cancelActiveOrder(activeOrder.id)}
                      className="rounded-lg border border-red-200 px-2.5 py-1.5 text-xs font-semibold text-red-600 hover:bg-red-50"
                    >
                      Cancel
                    </button>
                  </>
                )}
              </div>
            </div>
          )}

          {/* Past Orders Memory */}
          {user && orders.length > 1 && (
            <div className="rounded-2xl border border-zinc-200 bg-white p-4 shadow-xs">
              <h3 className="text-xs font-bold uppercase tracking-wide text-zinc-500">
                Recent Orders ({orders.length})
              </h3>
              <div className="mt-2 space-y-2">
                {orders.slice(0, 4).map((o) => (
                  <button
                    key={o.id}
                    onClick={() => setActiveOrder(o)}
                    className="flex w-full items-center justify-between rounded-lg border border-zinc-100 bg-zinc-50 px-2.5 py-2 text-left text-xs hover:border-orange-200"
                  >
                    <div>
                      <div className="font-semibold text-zinc-800">{o.restaurantName}</div>
                      <div className="text-[11px] text-zinc-500">
                        {o.items.map((i) => `${i.quantity}x ${i.name}`).join(", ")}
                      </div>
                    </div>
                    <div className="text-right">
                      <div className="font-bold text-zinc-900">₹{o.total}</div>
                      <div className="text-[10px] text-zinc-500">{o.status}</div>
                    </div>
                  </button>
                ))}
              </div>
            </div>
          )}
        </aside>
      </main>

      {/* Modals */}
      <AuthModal
        open={authModalOpen}
        onClose={() => setAuthModalOpen(false)}
        onAuthed={loadSession}
      />
      <ProfileModal
        open={profileModalOpen}
        user={user}
        onClose={() => setProfileModalOpen(false)}
        onSaved={loadSession}
      />
      <McpConnectModal
        open={mcpModalOpen}
        token={token}
        onClose={() => setMcpModalOpen(false)}
      />
    </div>
  );
}
