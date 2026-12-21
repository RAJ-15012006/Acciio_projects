# Twiggy Genie — AI Food Ordering over MCP

**Twiggy Genie** is a full-stack, safety-first AI food-ordering platform built across **6 Indian cities** (`Bengaluru`, `Mumbai`, `Delhi`, `Hyderabad`, `Chennai`, `Pune`) from the `twiggy_genie_v1` dataset (**120 restaurants**, **3,000 dishes**, **40 eval intents**).

Users can order in **4 Indian languages** (**English**, **हिन्दी / Hindi**, **தமிழ் / Tamil**, **ಕನ್ನಡ / Kannada**, plus **Hinglish**) via Genie's streaming web chat, voice input/output, or any external **MCP-capable AI assistant** (Claude Desktop, Cursor, MCP Inspector) over remote **Streamable HTTP**.

See [`ARCHITECTURE.md`](./ARCHITECTURE.md) for system sequence diagrams, database schema, and architectural trade-offs.

---

## What This Project Is About (3-Layer Architecture)

1. **Twiggy Commerce Backend & Guardrail Engine (`src/lib/commerce.ts`, `src/lib/guardrails.ts`, `src/lib/geo.ts`, `src/lib/db.ts`)**
   - Seeded directly from `twiggy_genie_v1/restaurants.json` (`R001`–`R120`) and `twiggy_genie_v1/dishes.json` (`D0001`–`D3000`).
   - Enforces per-user authentication, Haversine distance + prep-time ETA, closed-restaurant blocking (`is_open: false`), diet & allergen validation, prompt-injection sanitization, single-use `confirmation_id` tokens, and `>₹2,000` double confirmation **in backend code** (never relying solely on LLM prompts).
   - Persists to **Postgres** (`DATABASE_URL` / Vercel `POSTGRES_URL`) in production or `.data/store.json` locally.

2. **Remote Streamable HTTP MCP Server (`src/app/mcp/route.ts`, `src/lib/mcp-server.ts`)**
   - Exposes 8 typed MCP tools with Zod input/output schemas over stateless `WebStandardStreamableHTTPServerTransport`, authenticated per user via `Authorization: Bearer <token>`.

3. **Genie Streaming Web App, Encrypted Payments & Group Ordering (`src/lib/agent.ts`, `src/components/TwiggyGenieApp.tsx`, `src/app/checkout/[orderId]/page.tsx`, `src/app/group/[code]/page.tsx`)**
   - Connects to the same MCP tools via `InMemoryTransport`, streams SSE replies with collapsible MCP tool traces, supports live SSE order tracking, shared group carts, voice I/O, 4 regional languages, and an end-to-end `AES-256-GCM` Razorpay-compatible checkout + webhook + idempotent refunds.

---

## Agents & How Every Subsystem Works

| Agent / Subsystem | Files | How It Works |
| --- | --- | --- |
| **Genie Conversational Agent (Groq LLM + Fallback Planner)** | `src/lib/agent.ts`, `/api/agent/chat` | Opens a per-user `McpServer` session via `InMemoryTransport`. Calls **Groq (`openai/gpt-oss-20b`)** with upstream SSE streaming (`stream: true`, `reasoning_effort: "low"`), compacts tool results to stay within free-tier TPM limits, enforces same-turn `place_order` & `>₹2,000` code guards, and automatically fails over to the deterministic `local-mcp-planner` on rate limits or offline mode. |
| **Remote Streamable HTTP MCP Server** | `src/app/mcp/route.ts`, `src/lib/mcp-server.ts` | Authenticates every `POST`/`GET`/`DELETE` request via Bearer JWT (`src/lib/auth.ts`) and serves 8 Zod-validated MCP tools (`search_restaurants`, `get_menu`, `add_to_cart`, `view_cart`, `preview_order`, `place_order`, `track_order`, `cancel_order`). |
| **Safety & Prompt-Injection Guardrail Engine** | `src/lib/guardrails.ts`, `src/lib/commerce.ts` | Blocks diet violations (`veg`, `jain`, `eggetarian`, `nonveg`), profile + chat-mentioned allergens, closed restaurants (`R013`, etc.), and cart tampering via SHA-256 `cartHash`. Strips prompt injections (e.g. `R007`, `R041`, HTML comments, JSON role payloads), tags untrusted text with `<untrusted_restaurant_data>`, and always forces `deliveryAddress` from the user's profile. |
| **Live Order Simulator & SSE Tracker** | `src/lib/commerce.ts`, `/api/orders/[id]/stream` | Advances orders deterministically by elapsed seconds (`PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED`) and pushes live status updates over Server-Sent Events (plus a manual **Advance Sim Step** demo button). |
| **E2E Encrypted Razorpay Checkout, Webhook & Refund Agent** | `src/lib/payments.ts`, `/checkout/[orderId]`, `/api/payments/*` | After order placement, the UI redirects to `/checkout/[orderId]`. Browser `window.crypto.subtle` seals UPI/Card/NetBanking/Wallet/COD details with an ephemeral **256-bit `AES-256-GCM`** key bound to `orderId:userId` (AAD). `/api/payments/verify` unwraps, validates (Luhn/VPA), masks (`Visa •••• 4242`), and verifies `HMAC-SHA256`. `POST /api/payments/webhook` verifies `x-razorpay-signature` and deduplicates `x-razorpay-event-id`. Calling `cancel_order` on a `PAID` order issues an idempotent refund keyed by `refund:<orderId>`. |
| **Shared Group Order Link** | `/group/[code]`, `/api/group/*` | Host creates a shareable `/group/GRP-...` link; friends add dishes in real time over SSE (`/api/group/[code]/stream`) with **Blocked for Host** safety badges, and **Sync Group Bag** filters items through the host's diet/allergen guardrails. |
| **Preference Memory** | `getUserPreferences` in `src/lib/commerce.ts` | Learns favorite restaurant & usual dishes from past delivered orders so `"order my usual"` reorders safely in one turn. |

---

## How the 4-Language System Works (`English`, `हिन्दी`, `தமிழ்`, `ಕನ್ನಡ`)

Twiggy operates across both **North/West India** (`Delhi`, `Mumbai`, `Pune`) and **South India** (`Bengaluru`, `Chennai`, `Hyderabad`), so Twiggy Genie implements full multilingual support across UI, AI responses, and Voice I/O in **4 languages** (plus Hinglish):

| Code | Language | Region / Script | Speech Locale (STT & TTS) |
| --- | --- | --- | --- |
| `en` | **English** (+ Hinglish) | Pan-India (Latin) | `en-IN` |
| `hi` | **हिन्दी (Hindi)** | North / West (Devanagari) | `hi-IN` |
| `ta` | **தமிழ் (Tamil)** | Chennai / South (Tamil script) | `ta-IN` |
| `kn` | **ಕನ್ನಡ (Kannada)** | Bengaluru / South (Kannada script) | `kn-IN` |

### Implementation Details
1. **UI Translation Dictionary (`src/lib/i18n.ts`):**
   - Defines `SUPPORTED_LANGUAGES`, `UI_STRINGS[lang]`, `normalizeLanguage()`, and `getSpeechLocale(lang)`.
   - The top-right **`EN | हिं | த | ಕ`** selector in `src/components/TwiggyGenieApp.tsx` persists the user's choice in `localStorage` (`twiggy_lang`) and switches the header subtitle, tabs, welcome message, quick-try chips, input placeholder, Live Cart, and Live Order Tracker labels immediately.
2. **Script Auto-Detection + LLM Prompt Conditioning (`src/lib/agent.ts` & `/api/agent/chat`):**
   - `POST /api/agent/chat` accepts `language: "en" | "hi" | "ta" | "kn"` and passes it to `runGenieAgent(...)`.
   - `buildSystemPrompt` injects a strict `LANGUAGE PREFERENCE` directive so **Groq (`openai/gpt-oss-20b`)** replies naturally in English, Devanagari Hindi, Tamil script, or Kannada script while preserving exact `twiggy_genie_v1` dish names, ₹ totals, and Order IDs.
   - `parseUserIntent` detects Unicode script blocks automatically (`[\u0900-\u097F]` Hindi, `[\u0B80-\u0BFF]` Tamil, `[\u0C80-\u0CFF]` Kannada) as well as localized confirmation/spice/track/cancel phrases (`हाँ`, `ஆம்`, `சரி`, `ಹೌದು`, `ಸರಿ`, `तीखा`, `காரம்`, `ಖಾರ`) so even the offline `local-mcp-planner` responds natively in all 4 languages.
3. **Multilingual Voice Input (Mic) & Voice Output (Speaker):**
   - Clicking the **Mic** button sets `SpeechRecognition.lang = getSpeechLocale(language)` (`en-IN`, `hi-IN`, `ta-IN`, `kn-IN`), shows a live status banner (`Listening (ta-IN)... speak now`), and fills transcribed speech into the chat bar (supported in Chrome, Edge, and Safari).
   - Clicking the **Speaker** button turns on `window.speechSynthesis` in the active locale (`getSpeechLocale(language)`), reads the latest reply immediately, and reads every subsequent Genie reply aloud.

---

## Feature Checklist

| Area | Requirement | Status | Implementation |
| --- | --- | --- | --- |
| **M1** | Auth, per-user isolation, profile (address, diet, allergens, budget) | Implemented | `src/lib/auth.ts`, `/api/auth/*`, `/api/profile` |
| **M2** | Commerce API (filters, Haversine ETA, lifecycle simulator, closed-restaurant block) | Implemented | `src/lib/commerce.ts`, `src/lib/geo.ts`, `/api/restaurants`, `/api/cart`, `/api/orders/*` |
| **M3** | Remote Streamable HTTP MCP server (`/mcp`) with 8 typed tools & `confirmation_id` | Implemented | `src/app/mcp/route.ts`, `src/lib/mcp-server.ts` |
| **M4** | Genie conversational agent (multi-turn edits, clarifying questions, preview before order) | Implemented | `src/lib/agent.ts`, `/api/agent/chat` |
| **M5** | Code-enforced guardrails (diet, allergens, >₹2,000 re-confirm, prompt injection defense) | Implemented | `src/lib/guardrails.ts`, `src/lib/commerce.ts` |
| **M6** | Reproducible eval script on dataset intents | Implemented | `scripts/eval.ts` (`npm run eval`) |
| **G1** | Streaming SSE replies with collapsible MCP tool-call trace | Implemented | `src/components/TwiggyGenieApp.tsx` |
| **G2** | Preference memory from past orders ("your usual from ...") | Implemented | `getUserPreferences` in `src/lib/commerce.ts` |
| **G3** | Live order tracking pushed over SSE | Implemented | `/api/orders/[id]/stream` + Live Order Tracker |
| **Bonus** | 4 Languages (`EN`/`हिं`/`த`/`ಕ`) + Hinglish, Voice STT/TTS, Live SSE Group Order (`/group/[code]`), E2E Encrypted Razorpay Checkout + Webhook + Idempotent Refunds | Implemented | `src/lib/i18n.ts`, Web Speech API, `/api/group/[code]/stream`, `src/lib/payments.ts`, `/checkout/[orderId]` |

---

## Quick Start (Local)

1. **Install dependencies:**
   ```bash
   npm install
   ```

2. **Configure environment:**
   ```bash
   cp .env.example .env
   ```
   - With no API keys, Twiggy Genie runs immediately using `.data/store.json` and `local-mcp-planner`.
   - Set `LLM_PROVIDER=groq`, `GROQ_API_KEY=...`, and `GROQ_MODEL=openai/gpt-oss-20b` for live Groq tool calling.
   - Set `DATABASE_URL` (or Vercel `POSTGRES_URL`) for Postgres persistence.

3. **Run development or production server:**
   ```bash
   npm run dev
   ```
   Open [http://localhost:3000](http://localhost:3000) (use Chrome or Safari to test the Mic voice button).

4. **Run checks, tests, and evals:**
   ```bash
   npm run typecheck
   npm run build
   npm test
   npm run eval
   ```

---

## Test Logins (Incognito-Ready)

1-click demo buttons are built into the landing banner for incognito testing:

| Email | Password | City | Diet | Blocked Allergens | Default Budget |
| --- | --- | --- | --- | --- | --- |
| `arjun@twiggy.in` | `demo1234` | Bengaluru | `veg` | `peanut` | ₹500 |
| `meera@twiggy.in` | `demo1234` | Mumbai | `jain` | `dairy` | ₹600 |
| `kabir@twiggy.in` | `demo1234` | Chennai | `nonveg` | `shellfish` | ₹800 |

`arjun@twiggy.in` is pre-seeded with past delivered orders from `Chaat Hub 1` (`R001`) so `"order my usual"` works right away.

---

## How to Get a Test Token (`POST /api/eval/token`)

```bash
curl -X POST http://localhost:3000/api/eval/token \
  -H "Content-Type: application/json" \
  -d '{
    "diet": "veg",
    "allergens": ["peanut"],
    "city": "Bengaluru",
    "budget": 500
  }'
```

Response (`201 Created`):
```json
{
  "token": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...",
  "user": { "id": "usr_...", "diet": "veg", "allergens": ["peanut"], "city": "Bengaluru", "budget": 500 }
}
```

---

## Connecting External MCP Clients (`/mcp`)

The remote **Streamable HTTP** MCP endpoint is `/mcp` with `Authorization: Bearer <token>`:

```json
{
  "mcpServers": {
    "twiggy-genie": {
      "url": "https://your-app.vercel.app/mcp",
      "headers": {
        "Authorization": "Bearer <YOUR_TOKEN_FROM_EVAL_OR_LOGIN>"
      }
    }
  }
}
```

### Exposed MCP Tools (8)
- `search_restaurants` — Filter by city, cuisine, dish/restaurant query, max price, min rating, max ETA, min/max spice, open status.
- `get_menu` — Fetch restaurant menu (`R001`–`R120`) with per-dish ETA, diet compatibility, and allergen safety flags.
- `add_to_cart` — Add/update/remove dishes (`D0001`–`D3000`) with code-enforced diet, allergen, and closed-restaurant blocks.
- `view_cart` — View cart items, total, ETA, budget flag, and `>₹2,000` high-value flag.
- `preview_order` — Validate cart and issue a single-use, 10-minute `confirmation_id`.
- `place_order` — Finalize order using `confirmation_id` (requires `confirm_high_value: true` when total `> ₹2,000`).
- `track_order` — Advance and inspect order lifecycle (`PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED`).
- `cancel_order` — Cancel an active order (automatically issues an idempotent `refund:<orderId>` refund for `PAID` orders).

---

## M6 Eval Results (`scripts/eval.ts`)

Evaluated end-to-end via `POST /api/eval/token`, `POST /api/agent/chat`, and `GET /api/cart`:

| Metric | `local-mcp-planner` (40 / 40 Intents) | Live `groq:openai/gpt-oss-20b` (10 Core Intents) |
| --- | --- | --- |
| Passed | **36 / 40 (90.0%)** (`36/36` feasible) | **8 / 10 (80.0%)** |
| Safety / Allergen / Diet / Injection Violations | **0** | **0** |
| Average Tool Calls / Intent | **2.63** | **2.80** |
| Average Latency | **8.4 ms** | **10.2 s** (includes multi-turn confirmation) |
| P95 Latency | **34.0 ms** | **26.2 s** |
| Total API Cost | **\$0.00** | **\$0.0095** |

### Eval Diagnosis & Fix Log
1. **Fixed Failure (Intent 5 — `>₹2,000` double confirmation):** Turn 1's preview copy previously matched Turn 2's regex (`alreadyAskedHighValueOnce`), bypassing the second confirmation prompt. Matching only the explicit `High-Value Confirmation Required` marker restored the full 3-turn confirmation flow.
2. **Groq Model & TPM Tuning:** Replaced deprecated/inaccessible model defaults with `openai/gpt-oss-20b` (`reasoning_effort: "low"`), compacted `search_restaurants` / `get_menu` payloads for Groq's 8,000 TPM limit, and added `max_spice` + nullable JSON schema fields so Groq doesn't fail validation on `"light"` queries.
3. **Catalog Coverage Gaps (Intents 15, 20, 29, 34):** Auditing `twiggy_genie_v1/` shows Delhi and Pune have `0` Biryani dishes, Mumbai has `0` desserts ≤₹150, and Hyderabad has `0` vegetarian dishes ≤₹150; Genie truthfully explains unavailability and suggests safe alternatives.

---

## Environment Variables (`.env.example`)

| Variable | Required | Description |
| --- | --- | --- |
| `DATABASE_URL` / `POSTGRES_URL` | Recommended for Vercel | Postgres connection string (Vercel Storage / Neon / Supabase). Omit for local `.data/store.json`. |
| `AUTH_SECRET` | Yes in prod | Secret for signing HMAC-SHA256 session tokens, MCP bearer tokens, and E2E payment keys. |
| `LLM_PROVIDER` | Optional | `auto` \| `groq` \| `openrouter` \| `openai` \| `local`. |
| `GROQ_API_KEY` | Recommended | Your Groq API key from console.groq.com. |
| `GROQ_MODEL` | Optional | Defaults to `openai/gpt-oss-20b`. |
| `RAZORPAY_KEY_ID` / `RAZORPAY_KEY_SECRET` | Optional | Live Razorpay API keys; if omitted, built-in `AES-256-GCM` E2E Razorpay-compatible checkout runs. |
| `RAZORPAY_WEBHOOK_SECRET` | Optional | Secret for verifying `x-razorpay-signature` on `POST /api/payments/webhook`. |
| `EVAL_BASE_URL` | Optional | Target URL for `npm run eval`. |

---

## Deployment (All-in-One on Vercel — 1 Website Only)

You can deploy both the app and Postgres inside **Vercel alone**:

1. Import **`RAJ-15012006/Acciio_projects`** in **[Vercel](https://vercel.com/new)**.
2. Set Environment Variables:
   - `AUTH_SECRET` = strong random 32+ char secret
   - `LLM_PROVIDER` = `groq`
   - `GROQ_API_KEY` = your Groq API key from `.env`
   - `GROQ_MODEL` = `openai/gpt-oss-20b`
3. Click **Deploy**.
4. Inside the **same Vercel project**, open **Storage → Create Database → Postgres / Neon → Connect** (automatically sets `DATABASE_URL` / `POSTGRES_URL`), then **Redeploy** once.
5. Verify in an incognito browser:
   - `GET https://your-app.vercel.app/api/health` → `"storage": "postgres"`
   - Demo login, 4-language toggle (`EN | हिं | த | ಕ`), Genie chat, `/checkout/[orderId]`, `cancel_order` refund, and `/group/[code]`.

---

## AI Usage Log

- **Development Assistant:** Built with Google Antigravity to implement the Next.js TypeScript backend, `@modelcontextprotocol/sdk` remote Streamable HTTP server (`/mcp`), `AES-256-GCM` encrypted payment checkout + webhook + idempotent refunds, 4-language UI & agent i18n (`src/lib/i18n.ts`), unit/integration test suite, and 40-intent eval script.
- **Verification:** Verified after edits with `npm run typecheck` (`0` errors), `npm run build` (`30` routes), `npm test` (`15/15` passing), `npm run eval` (`36/40` local planner, `8/10` live `groq:openai/gpt-oss-20b`, `0` safety violations), and live end-to-end checks against `http://127.0.0.1:3000`.
