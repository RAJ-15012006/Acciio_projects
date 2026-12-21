# Twiggy Genie — AI Food Ordering over MCP

Order food safely across 6 Indian cities (`Bengaluru`, `Mumbai`, `Delhi`, `Hyderabad`, `Chennai`, `Pune`) from **Genie's streaming web chat** or any **MCP-capable AI assistant** (Claude Desktop, Cursor, MCP Inspector).

See [`ARCHITECTURE.md`](./ARCHITECTURE.md) for system diagrams, data models, and engineering trade-offs.

---

## Feature Status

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
| **Bonus** | Voice ordering (STT/TTS), 4 Languages (English, हिन्दी, தமிழ், ಕನ್ನಡ) + Hinglish, Live SSE Group Order (`/group/[code]`), E2E Encrypted Razorpay Checkout + Webhook + Idempotent Refunds | Implemented | Web Speech API (`en-IN`/`hi-IN`/`ta-IN`/`kn-IN`) + `src/lib/i18n.ts` + `/api/group/[code]/stream` + AES-256-GCM / HMAC-SHA256 `/api/payments/*` |

---

## Quick Start (Local)

1. **Install dependencies:**
   ```bash
   npm install
   ```

2. **Configure environment (optional for local dev):**
   ```bash
   cp .env.example .env
   ```
   - With no `.env` changes, Twiggy Genie runs immediately using the local file-backed JSON store (`.data/store.json`) and the built-in MCP tool planner (`local-mcp-planner`).
   - Add `GEMINI_API_KEY`, `GROQ_API_KEY`, `OPENROUTER_API_KEY`, or `OPENAI_API_KEY` to enable external LLM tool calling.
   - Add `DATABASE_URL` (Neon / Supabase Postgres) for persistent cloud storage.

3. **Run development server:**
   ```bash
   npm run dev
   ```
   Open [http://localhost:3000](http://localhost:3000).

4. **Run production build, tests, and 40-intent eval:**
   ```bash
   npm run typecheck
   npm run build
   npm test
   npm run eval
   ```

---

## Test Logins (Incognito-Ready)

The UI includes 1-click demo login buttons for incognito testing, or you can sign in with:

| Email | Password | City | Diet | Blocked Allergens | Default Budget |
| --- | --- | --- | --- | --- | --- |
| `arjun@twiggy.in` | `demo1234` | Bengaluru | `veg` | `peanut` | ₹500 |
| `meera@twiggy.in` | `demo1234` | Mumbai | `jain` | `dairy` | ₹600 |
| `kabir@twiggy.in` | `demo1234` | Chennai | `nonveg` | `shellfish` | ₹800 |

`arjun@twiggy.in` is pre-seeded with past delivered orders from `Chaat Hub 1` (`R001`) so preference memory ("order my usual") works immediately.

---

## How to Get a Test Token (`POST /api/eval/token`)

Automated test suites and external MCP clients can create an isolated user with custom dietary rules and obtain an MCP bearer token:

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

The remote **Streamable HTTP** MCP endpoint is exposed at `/mcp` and authenticates every request with `Authorization: Bearer <token>`.

### MCP Inspector / Cursor / Claude Desktop Config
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

*(For Claude Desktop versions that only support stdio in local config, wrap with `npx -y mcp-remote https://your-app.vercel.app/mcp --header "Authorization:Bearer <TOKEN>"`.)*

### Exposed MCP Tools (8)
- `search_restaurants` — Filter by city, cuisine, dish/restaurant query, max price, min rating, max ETA, spice level, open status.
- `get_menu` — Fetch restaurant menu (`R001`–`R120`) with per-dish ETA, diet compatibility, and allergen safety flags.
- `add_to_cart` — Add/update/remove dishes (`D0001`–`D3000`) with code-enforced diet, allergen, and closed-restaurant blocks.
- `view_cart` — View items, total, ETA, budget check, and `>₹2,000` high-value flag.
- `preview_order` — Validate cart and issue a single-use, 10-minute `confirmation_id`.
- `place_order` — Finalize order using `confirmation_id` (requires `confirm_high_value: true` when total `> ₹2,000`).
- `track_order` — Advance and inspect simulated order lifecycle (`PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED`).
- `cancel_order` — Cancel an active order owned by the user (issues an idempotent `refund:<orderId>` refund automatically for `PAID` orders).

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
1. **Fixed Failure (Intent 5 — `>₹2,000` double confirmation):** Initially, Turn 1's preview copy included the phrase `"above ₹2,000"`, causing Turn 2's regex (`alreadyAskedHighValueOnce`) to prematurely treat the first `"yes"` as the second confirmation. Updating the Turn 2 check to match only the dedicated second-prompt marker (`High-Value Confirmation Required`) restored the full 3-turn gate (`preview` → `"yes"` → `"confirm"` → `place_order`).
2. **Remaining 4 Misses (Intents 15, 20, 29, 34 — Catalog Coverage Gaps):** Auditing `twiggy_genie_v1/restaurants.json` and `dishes.json` confirms that Delhi and Pune contain `0` Biryani dishes, Mumbai contains `0` Desserts restaurants or dessert dishes ≤₹150, and Hyderabad contains `0` vegetarian dishes ≤₹150. Rather than fabricating items or violating city/price constraints, Genie truthfully reports unavailability and offers safe alternatives.

---

## Environment Variables (`.env.example`)

| Variable | Required | Description |
| --- | --- | --- |
| `DATABASE_URL` | Recommended for Vercel | Postgres connection string (Neon / Supabase). Omit for local `.data/store.json`. |
| `AUTH_SECRET` | Yes in prod | Secret for signing HMAC-SHA256 session & MCP bearer tokens. |
| `LLM_PROVIDER` | Optional | `auto` \| `gemini` \| `groq` \| `openrouter` \| `openai` \| `local`. |
| `GEMINI_API_KEY` | Optional | Google Gemini API key (`gemini-2.5-flash`). |
| `GROQ_API_KEY` | Optional | Groq API key (`llama-3.3-70b-versatile`). |
| `OPENROUTER_API_KEY` | Optional | OpenRouter API key. |
| `OPENAI_API_KEY` | Optional | OpenAI API key (`gpt-4o-mini`). |
| `EVAL_BASE_URL` | Optional | Target URL for `npm run eval` (defaults to starting local server). |

---

## Deployment (All-in-One on Vercel — 1 Website Only)

You can deploy both the app and Postgres inside **Vercel alone** without setting up a second website:

1. Push this repository to GitHub (`https://github.com/RAJ-15012006/Acciio_projects`), ensuring `.env` and `.data/` stay gitignored.
2. In **[Vercel](https://vercel.com/new)**, import `RAJ-15012006/Acciio_projects` and set your app environment variables:
   - `AUTH_SECRET` = strong random 32+ char secret
   - `LLM_PROVIDER` = `groq` (or `auto`)
   - `GROQ_API_KEY` = your Groq key
   - `GROQ_MODEL` = `openai/gpt-oss-20b`
3. Deploy, then inside the **same Vercel project** go to **Storage → Create Database → Neon / Postgres → Connect**. Vercel automatically injects `DATABASE_URL` / `POSTGRES_URL` (supported automatically by `src/lib/db.ts`).
4. Click **Redeploy** once in Vercel so the connected database is active, then verify:
   - `GET https://your-app.vercel.app/api/health` (`"storage": "postgres"`)
   - `POST https://your-app.vercel.app/api/eval/token`
   - Incognito browser flow at `https://your-app.vercel.app`

---

## AI Usage Log

- **Development Assistant:** Used Google Antigravity to scaffold the Next.js TypeScript application, wire `@modelcontextprotocol/sdk` (`WebStandardStreamableHTTPServerTransport`), write the unit/MCP integration tests and 40-intent eval harness, and debug the stateless Streamable HTTP JSON response fix and the `>₹2,000` turn-state fix.
- **Verification:** Every API route, MCP tool, guardrail, and eval metric was verified by running `npm run typecheck`, `npm run build`, `npm test` (12/12 pass), `npm run eval` (36/40 pass on local planner, 8/10 pass on live `groq:openai/gpt-oss-20b`, 0 safety violations), and live browser QA on `http://127.0.0.1:3000`.
