import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { Pool } from "pg";
import restaurantsRaw from "../../twiggy_genie_v1/restaurants.json";
import dishesRaw from "../../twiggy_genie_v1/dishes.json";
import { hashPassword } from "./auth";
import { getCityCenter, normalizeCity } from "./geo";
import { normalizeAllergens, normalizeDiet } from "./guardrails";
import {
  Cart,
  DietType,
  Dish,
  GroupSession,
  Order,
  OrderConfirmation,
  Restaurant,
  User,
} from "./types";

const RESTAURANTS: Restaurant[] = restaurantsRaw as Restaurant[];
const DISHES: Dish[] = dishesRaw as Dish[];

const RESTAURANT_MAP = new Map<string, Restaurant>(RESTAURANTS.map((r) => [r.id, r]));
const DISH_MAP = new Map<string, Dish>(DISHES.map((d) => [d.id, d]));
const DISHES_BY_RESTAURANT = new Map<string, Dish[]>();
for (const dish of DISHES) {
  const list = DISHES_BY_RESTAURANT.get(dish.restaurant_id) ?? [];
  list.push(dish);
  DISHES_BY_RESTAURANT.set(dish.restaurant_id, list);
}

interface LocalStoreData {
  users: Record<string, User>;
  emailToUserId: Record<string, string>;
  carts: Record<string, Cart>;
  confirmations: Record<string, OrderConfirmation>;
  orders: Record<string, Order>;
  userOrderIds: Record<string, string[]>;
  groups?: Record<string, GroupSession>;
  webhookEvents?: Record<string, string>;
  seeded: boolean;
}

function buildSeedUsersAndOrders(): {
  users: User[];
  orders: Order[];
} {
  const now = new Date().toISOString();
  const past1 = new Date(Date.now() - 1000 * 60 * 60 * 48).toISOString();
  const past2 = new Date(Date.now() - 1000 * 60 * 60 * 20).toISOString();

  const blr = getCityCenter("Bengaluru");
  const mum = getCityCenter("Mumbai");
  const chn = getCityCenter("Chennai");

  const arjun: User = {
    id: "user_demo_arjun",
    email: "arjun@twiggy.in",
    name: "Arjun Mehta",
    passwordHash: hashPassword("demo1234"),
    diet: "veg",
    allergens: ["peanut"],
    city: blr.city,
    address: blr.defaultAddress,
    lat: blr.lat,
    lng: blr.lng,
    budget: 500,
    createdAt: now,
  };

  const meera: User = {
    id: "user_demo_meera",
    email: "meera@twiggy.in",
    name: "Meera Shah",
    passwordHash: hashPassword("demo1234"),
    diet: "jain",
    allergens: ["dairy"],
    city: mum.city,
    address: mum.defaultAddress,
    lat: mum.lat,
    lng: mum.lng,
    budget: 600,
    createdAt: now,
  };

  const kabir: User = {
    id: "user_demo_kabir",
    email: "kabir@twiggy.in",
    name: "Kabir Nair",
    passwordHash: hashPassword("demo1234"),
    diet: "nonveg",
    allergens: ["shellfish"],
    city: chn.city,
    address: chn.defaultAddress,
    lat: chn.lat,
    lng: chn.lng,
    budget: 800,
    createdAt: now,
  };

  const r1 = RESTAURANT_MAP.get("R001");
  const d1 = DISH_MAP.get("D0001");
  const d5 = DISH_MAP.get("D0005");
  const pastOrders: Order[] = [];

  if (r1 && d1 && d5) {
    pastOrders.push({
      id: "ORD-DEMO-1001",
      userId: arjun.id,
      restaurantId: r1.id,
      restaurantName: r1.name,
      restaurantCity: r1.city,
      items: [
        {
          dishId: d1.id,
          restaurantId: r1.id,
          name: d1.name,
          price: d1.price,
          quantity: 1,
          veg_type: d1.veg_type,
          jain_friendly: d1.jain_friendly,
          spice_level: d1.spice_level,
          allergens: d1.allergens,
          prep_minutes: d1.prep_minutes,
        },
      ],
      subtotal: d1.price,
      deliveryFee: 25,
      taxes: Math.round(d1.price * 0.05),
      total: d1.price + 25 + Math.round(d1.price * 0.05),
      status: "DELIVERED",
      deliveryAddress: arjun.address,
      etaMinutes: 22,
      placedAt: past1,
      updatedAt: past1,
      timeline: [
        { status: "PLACED", at: past1, note: "Order placed" },
        { status: "ACCEPTED", at: past1, note: "Accepted by restaurant" },
        { status: "PREPARING", at: past1, note: "Kitchen preparing your food" },
        { status: "OUT_FOR_DELIVERY", at: past1, note: "Delivery partner on the way" },
        { status: "DELIVERED", at: past1, note: "Delivered safely" },
      ],
    });

    pastOrders.push({
      id: "ORD-DEMO-1002",
      userId: arjun.id,
      restaurantId: r1.id,
      restaurantName: r1.name,
      restaurantCity: r1.city,
      items: [
        {
          dishId: d5.id,
          restaurantId: r1.id,
          name: d5.name,
          price: d5.price,
          quantity: 1,
          veg_type: d5.veg_type,
          jain_friendly: d5.jain_friendly,
          spice_level: d5.spice_level,
          allergens: d5.allergens,
          prep_minutes: d5.prep_minutes,
        },
      ],
      subtotal: d5.price,
      deliveryFee: 25,
      taxes: Math.round(d5.price * 0.05),
      total: d5.price + 25 + Math.round(d5.price * 0.05),
      status: "DELIVERED",
      deliveryAddress: arjun.address,
      etaMinutes: 26,
      placedAt: past2,
      updatedAt: past2,
      timeline: [
        { status: "PLACED", at: past2, note: "Order placed" },
        { status: "ACCEPTED", at: past2, note: "Accepted by restaurant" },
        { status: "PREPARING", at: past2, note: "Kitchen preparing your food" },
        { status: "OUT_FOR_DELIVERY", at: past2, note: "Delivery partner on the way" },
        { status: "DELIVERED", at: past2, note: "Delivered safely" },
      ],
    });
  }

  return { users: [arjun, meera, kabir], orders: pastOrders };
}

// ---------------- Local File Store ----------------

let localWriteQueue = Promise.resolve();

function resolveLocalStorePath(): string {
  const cwdData = path.join(process.cwd(), ".data", "store.json");
  try {
    fs.mkdirSync(path.dirname(cwdData), { recursive: true });
    return cwdData;
  } catch {
    const tmpData = path.join("/tmp", "twiggy-genie-store.json");
    return tmpData;
  }
}

function readLocalStore(): LocalStoreData {
  const filePath = resolveLocalStorePath();
  if (fs.existsSync(filePath)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(filePath, "utf8")) as LocalStoreData;
      if (parsed && parsed.users) return parsed;
    } catch {
      // fall through and re-seed
    }
  }

  const { users, orders } = buildSeedUsersAndOrders();
  const data: LocalStoreData = {
    users: {},
    emailToUserId: {},
    carts: {},
    confirmations: {},
    orders: {},
    userOrderIds: {},
    groups: {},
    seeded: true,
  };
  for (const u of users) {
    data.users[u.id] = u;
    data.emailToUserId[u.email.toLowerCase()] = u.id;
  }
  for (const o of orders) {
    data.orders[o.id] = o;
    const list = data.userOrderIds[o.userId] ?? [];
    list.unshift(o.id);
    data.userOrderIds[o.userId] = list;
  }
  fs.writeFileSync(filePath, JSON.stringify(data, null, 2), "utf8");
  return data;
}

function writeLocalStore(data: LocalStoreData): void {
  const filePath = resolveLocalStorePath();
  const tmpPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2), "utf8");
  fs.renameSync(tmpPath, filePath);
}

function withLocalStore<T>(fn: (store: LocalStoreData) => T): Promise<T> {
  const next = localWriteQueue.then(() => {
    const store = readLocalStore();
    const result = fn(store);
    writeLocalStore(store);
    return result;
  });
  localWriteQueue = next.then(
    () => undefined,
    () => undefined
  );
  return next;
}

// ---------------- Postgres Backend ----------------

let pgPool: Pool | null = null;
let pgInitPromise: Promise<void> | null = null;

function resolveDatabaseUrl(): string | undefined {
  return (
    process.env.DATABASE_URL?.trim() ||
    process.env.POSTGRES_URL?.trim() ||
    process.env.POSTGRES_PRISMA_URL?.trim() ||
    undefined
  );
}

function getPgPool(): Pool | null {
  const url = resolveDatabaseUrl();
  if (!url) return null;
  if (!pgPool) {
    pgPool = new Pool({
      connectionString: url,
      ssl: url.includes("localhost") || url.includes("127.0.0.1") ? false : { rejectUnauthorized: false },
    });
  }
  return pgPool;
}

async function ensurePgReady(pool: Pool): Promise<void> {
  if (!pgInitPromise) {
    pgInitPromise = (async () => {
      await pool.query(`
        CREATE TABLE IF NOT EXISTS twiggy_users (
          id TEXT PRIMARY KEY,
          email TEXT UNIQUE NOT NULL,
          name TEXT NOT NULL,
          password_hash TEXT NOT NULL,
          diet TEXT NOT NULL,
          allergens JSONB NOT NULL DEFAULT '[]'::jsonb,
          city TEXT NOT NULL,
          address TEXT NOT NULL,
          lat DOUBLE PRECISION NOT NULL,
          lng DOUBLE PRECISION NOT NULL,
          budget INTEGER NOT NULL DEFAULT 500,
          is_eval_user BOOLEAN NOT NULL DEFAULT FALSE,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
        CREATE TABLE IF NOT EXISTS twiggy_carts (
          user_id TEXT PRIMARY KEY REFERENCES twiggy_users(id) ON DELETE CASCADE,
          restaurant_id TEXT,
          restaurant_name TEXT,
          items JSONB NOT NULL DEFAULT '[]'::jsonb,
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
        CREATE TABLE IF NOT EXISTS twiggy_confirmations (
          confirmation_id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL REFERENCES twiggy_users(id) ON DELETE CASCADE,
          restaurant_id TEXT NOT NULL,
          cart_hash TEXT NOT NULL,
          total INTEGER NOT NULL,
          requires_high_value_confirmation BOOLEAN NOT NULL DEFAULT FALSE,
          delivery_address TEXT NOT NULL,
          eta_minutes INTEGER NOT NULL,
          created_at BIGINT NOT NULL,
          expires_at BIGINT NOT NULL,
          used BOOLEAN NOT NULL DEFAULT FALSE
        );
        CREATE TABLE IF NOT EXISTS twiggy_orders (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL REFERENCES twiggy_users(id) ON DELETE CASCADE,
          restaurant_id TEXT NOT NULL,
          restaurant_name TEXT NOT NULL,
          restaurant_city TEXT NOT NULL,
          items JSONB NOT NULL,
          subtotal INTEGER NOT NULL,
          delivery_fee INTEGER NOT NULL,
          taxes INTEGER NOT NULL,
          total INTEGER NOT NULL,
          status TEXT NOT NULL,
          delivery_address TEXT NOT NULL,
          eta_minutes INTEGER NOT NULL,
          placed_at TIMESTAMPTZ NOT NULL,
          updated_at TIMESTAMPTZ NOT NULL,
          timeline JSONB NOT NULL,
          cancellation_reason TEXT,
          payment_status TEXT DEFAULT 'PENDING',
          payment_method TEXT,
          payment_label TEXT,
          payment_txn_id TEXT,
          payment_gateway TEXT,
          checkout_url TEXT,
          refund_status TEXT DEFAULT 'NONE',
          refund_id TEXT,
          refund_amount INTEGER,
          refund_idempotency_key TEXT,
          refunded_at TIMESTAMPTZ
        );
        ALTER TABLE twiggy_orders ADD COLUMN IF NOT EXISTS payment_status TEXT DEFAULT 'PENDING';
        ALTER TABLE twiggy_orders ADD COLUMN IF NOT EXISTS payment_method TEXT;
        ALTER TABLE twiggy_orders ADD COLUMN IF NOT EXISTS payment_label TEXT;
        ALTER TABLE twiggy_orders ADD COLUMN IF NOT EXISTS payment_txn_id TEXT;
        ALTER TABLE twiggy_orders ADD COLUMN IF NOT EXISTS payment_gateway TEXT;
        ALTER TABLE twiggy_orders ADD COLUMN IF NOT EXISTS checkout_url TEXT;
        ALTER TABLE twiggy_orders ADD COLUMN IF NOT EXISTS refund_status TEXT DEFAULT 'NONE';
        ALTER TABLE twiggy_orders ADD COLUMN IF NOT EXISTS refund_id TEXT;
        ALTER TABLE twiggy_orders ADD COLUMN IF NOT EXISTS refund_amount INTEGER;
        ALTER TABLE twiggy_orders ADD COLUMN IF NOT EXISTS refund_idempotency_key TEXT;
        ALTER TABLE twiggy_orders ADD COLUMN IF NOT EXISTS refunded_at TIMESTAMPTZ;
        CREATE TABLE IF NOT EXISTS twiggy_webhook_events (
          event_id TEXT PRIMARY KEY,
          event_type TEXT NOT NULL,
          processed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
        CREATE TABLE IF NOT EXISTS twiggy_groups (
          code TEXT PRIMARY KEY,
          host_user_id TEXT NOT NULL REFERENCES twiggy_users(id) ON DELETE CASCADE,
          host_name TEXT NOT NULL,
          host_diet TEXT DEFAULT 'veg',
          host_allergens JSONB DEFAULT '[]'::jsonb,
          city TEXT NOT NULL,
          restaurant_id TEXT,
          restaurant_name TEXT,
          items JSONB NOT NULL DEFAULT '[]'::jsonb,
          status TEXT NOT NULL DEFAULT 'OPEN',
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          expires_at TIMESTAMPTZ NOT NULL
        );
        ALTER TABLE twiggy_groups ADD COLUMN IF NOT EXISTS host_diet TEXT DEFAULT 'veg';
        ALTER TABLE twiggy_groups ADD COLUMN IF NOT EXISTS host_allergens JSONB DEFAULT '[]'::jsonb;
      `);

      const { users, orders } = buildSeedUsersAndOrders();
      for (const u of users) {
        await pool.query(
          `INSERT INTO twiggy_users (id, email, name, password_hash, diet, allergens, city, address, lat, lng, budget, is_eval_user, created_at)
           VALUES ($1,$2,$3,$4,$5,$6::jsonb,$7,$8,$9,$10,$11,$12,$13)
           ON CONFLICT (id) DO NOTHING`,
          [
            u.id,
            u.email.toLowerCase(),
            u.name,
            u.passwordHash,
            u.diet,
            JSON.stringify(u.allergens),
            u.city,
            u.address,
            u.lat,
            u.lng,
            u.budget,
            false,
            u.createdAt,
          ]
        );
      }
      for (const o of orders) {
        await pool.query(
          `INSERT INTO twiggy_orders (id, user_id, restaurant_id, restaurant_name, restaurant_city, items, subtotal, delivery_fee, taxes, total, status, delivery_address, eta_minutes, placed_at, updated_at, timeline, cancellation_reason)
           VALUES ($1,$2,$3,$4,$5,$6::jsonb,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16::jsonb,$17)
           ON CONFLICT (id) DO NOTHING`,
          [
            o.id,
            o.userId,
            o.restaurantId,
            o.restaurantName,
            o.restaurantCity,
            JSON.stringify(o.items),
            o.subtotal,
            o.deliveryFee,
            o.taxes,
            o.total,
            o.status,
            o.deliveryAddress,
            o.etaMinutes,
            o.placedAt,
            o.updatedAt,
            JSON.stringify(o.timeline),
            o.cancellationReason ?? null,
          ]
        );
      }
    })();
  }
  return pgInitPromise;
}

function mapPgUser(row: Record<string, unknown>): User {
  return {
    id: String(row.id),
    email: String(row.email),
    name: String(row.name),
    passwordHash: String(row.password_hash),
    diet: normalizeDiet(String(row.diet)),
    allergens: Array.isArray(row.allergens) ? (row.allergens as string[]) : [],
    city: String(row.city),
    address: String(row.address),
    lat: Number(row.lat),
    lng: Number(row.lng),
    budget: Number(row.budget),
    isEvalUser: Boolean(row.is_eval_user),
    createdAt: new Date(String(row.created_at)).toISOString(),
  };
}

function mapPgOrder(row: Record<string, unknown>): Order {
  return {
    id: String(row.id),
    userId: String(row.user_id),
    restaurantId: String(row.restaurant_id),
    restaurantName: String(row.restaurant_name),
    restaurantCity: String(row.restaurant_city),
    items: (row.items as Order["items"]) ?? [],
    subtotal: Number(row.subtotal),
    deliveryFee: Number(row.delivery_fee),
    taxes: Number(row.taxes),
    total: Number(row.total),
    status: String(row.status) as Order["status"],
    deliveryAddress: String(row.delivery_address),
    etaMinutes: Number(row.eta_minutes),
    placedAt: new Date(String(row.placed_at)).toISOString(),
    updatedAt: new Date(String(row.updated_at)).toISOString(),
    timeline: (row.timeline as Order["timeline"]) ?? [],
    cancellationReason: row.cancellation_reason ? String(row.cancellation_reason) : undefined,
    paymentStatus: (row.payment_status ? String(row.payment_status) : "PENDING") as Order["paymentStatus"],
    paymentMethod: row.payment_method ? (String(row.payment_method) as Order["paymentMethod"]) : undefined,
    paymentLabel: row.payment_label ? String(row.payment_label) : undefined,
    paymentTxnId: row.payment_txn_id ? String(row.payment_txn_id) : undefined,
    paymentGateway: row.payment_gateway
      ? (String(row.payment_gateway) as Order["paymentGateway"])
      : undefined,
    checkoutUrl: row.checkout_url ? String(row.checkout_url) : undefined,
    refundStatus: (row.refund_status ? String(row.refund_status) : "NONE") as Order["refundStatus"],
    refundId: row.refund_id ? String(row.refund_id) : undefined,
    refundAmount: row.refund_amount !== null && row.refund_amount !== undefined ? Number(row.refund_amount) : undefined,
    refundIdempotencyKey: row.refund_idempotency_key ? String(row.refund_idempotency_key) : undefined,
    refundedAt: row.refunded_at ? new Date(String(row.refunded_at)).toISOString() : undefined,
  };
}

// ---------------- Public Catalog & Storage API ----------------

export const catalog = {
  getAllRestaurants(): Restaurant[] {
    return RESTAURANTS;
  },
  getRestaurant(id: string): Restaurant | undefined {
    return RESTAURANT_MAP.get(id.toUpperCase());
  },
  getAllDishes(): Dish[] {
    return DISHES;
  },
  getDish(id: string): Dish | undefined {
    return DISH_MAP.get(id.toUpperCase());
  },
  getDishesByRestaurant(restaurantId: string): Dish[] {
    return DISHES_BY_RESTAURANT.get(restaurantId.toUpperCase()) ?? [];
  },
};

export const db = {
  storageMode(): "postgres" | "local-json" {
    return resolveDatabaseUrl() ? "postgres" : "local-json";
  },

  async createUser(input: {
    email: string;
    name: string;
    passwordHash: string;
    diet?: string;
    allergens?: string[];
    city?: string;
    address?: string;
    lat?: number;
    lng?: number;
    budget?: number;
    isEvalUser?: boolean;
  }): Promise<User> {
    const city = normalizeCity(input.city);
    const center = getCityCenter(city);
    const user: User = {
      id: `usr_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`,
      email: input.email.trim().toLowerCase(),
      name: input.name.trim() || "Twiggy User",
      passwordHash: input.passwordHash,
      diet: normalizeDiet(input.diet),
      allergens: normalizeAllergens(input.allergens),
      city,
      address: input.address?.trim() || center.defaultAddress,
      lat: typeof input.lat === "number" ? input.lat : center.lat,
      lng: typeof input.lng === "number" ? input.lng : center.lng,
      budget: typeof input.budget === "number" && input.budget > 0 ? Math.round(input.budget) : 500,
      isEvalUser: Boolean(input.isEvalUser),
      createdAt: new Date().toISOString(),
    };

    const pool = getPgPool();
    if (pool) {
      await ensurePgReady(pool);
      await pool.query(
        `INSERT INTO twiggy_users (id, email, name, password_hash, diet, allergens, city, address, lat, lng, budget, is_eval_user, created_at)
         VALUES ($1,$2,$3,$4,$5,$6::jsonb,$7,$8,$9,$10,$11,$12,$13)`,
        [
          user.id,
          user.email,
          user.name,
          user.passwordHash,
          user.diet,
          JSON.stringify(user.allergens),
          user.city,
          user.address,
          user.lat,
          user.lng,
          user.budget,
          Boolean(user.isEvalUser),
          user.createdAt,
        ]
      );
      return user;
    }

    return withLocalStore((store) => {
      if (store.emailToUserId[user.email]) {
        throw new Error("EMAIL_EXISTS");
      }
      store.users[user.id] = user;
      store.emailToUserId[user.email] = user.id;
      return user;
    });
  },

  async getUserByEmail(email: string): Promise<User | null> {
    const clean = email.trim().toLowerCase();
    const pool = getPgPool();
    if (pool) {
      await ensurePgReady(pool);
      const res = await pool.query(`SELECT * FROM twiggy_users WHERE email = $1`, [clean]);
      return res.rows[0] ? mapPgUser(res.rows[0]) : null;
    }
    const store = readLocalStore();
    const uid = store.emailToUserId[clean];
    return uid ? store.users[uid] ?? null : null;
  },

  async getUserById(userId: string): Promise<User | null> {
    const pool = getPgPool();
    if (pool) {
      await ensurePgReady(pool);
      const res = await pool.query(`SELECT * FROM twiggy_users WHERE id = $1`, [userId]);
      return res.rows[0] ? mapPgUser(res.rows[0]) : null;
    }
    const store = readLocalStore();
    return store.users[userId] ?? null;
  },

  async updateUserProfile(
    userId: string,
    patch: Partial<{
      name: string;
      diet: DietType;
      allergens: string[];
      city: string;
      address: string;
      lat: number;
      lng: number;
      budget: number;
    }>
  ): Promise<User | null> {
    const existing = await this.getUserById(userId);
    if (!existing) return null;

    const nextCity = patch.city ? normalizeCity(patch.city) : existing.city;
    const cityChanged = nextCity !== existing.city;
    const center = getCityCenter(nextCity);

    const updated: User = {
      ...existing,
      name: patch.name?.trim() || existing.name,
      diet: patch.diet ? normalizeDiet(patch.diet) : existing.diet,
      allergens:
        patch.allergens !== undefined
          ? normalizeAllergens(patch.allergens)
          : existing.allergens,
      city: nextCity,
      address:
        patch.address?.trim() || (cityChanged ? center.defaultAddress : existing.address),
      lat: typeof patch.lat === "number" ? patch.lat : cityChanged ? center.lat : existing.lat,
      lng: typeof patch.lng === "number" ? patch.lng : cityChanged ? center.lng : existing.lng,
      budget:
        typeof patch.budget === "number" && patch.budget > 0
          ? Math.round(patch.budget)
          : existing.budget,
    };

    const pool = getPgPool();
    if (pool) {
      await ensurePgReady(pool);
      await pool.query(
        `UPDATE twiggy_users
         SET name=$2, diet=$3, allergens=$4::jsonb, city=$5, address=$6, lat=$7, lng=$8, budget=$9
         WHERE id=$1`,
        [
          userId,
          updated.name,
          updated.diet,
          JSON.stringify(updated.allergens),
          updated.city,
          updated.address,
          updated.lat,
          updated.lng,
          updated.budget,
        ]
      );
      return updated;
    }

    return withLocalStore((store) => {
      store.users[userId] = updated;
      return updated;
    });
  },

  async getCart(userId: string): Promise<Cart> {
    const empty: Cart = {
      userId,
      restaurantId: null,
      restaurantName: null,
      items: [],
      updatedAt: new Date().toISOString(),
    };

    const pool = getPgPool();
    if (pool) {
      await ensurePgReady(pool);
      const res = await pool.query(`SELECT * FROM twiggy_carts WHERE user_id = $1`, [userId]);
      if (!res.rows[0]) return empty;
      const row = res.rows[0];
      return {
        userId,
        restaurantId: row.restaurant_id ? String(row.restaurant_id) : null,
        restaurantName: row.restaurant_name ? String(row.restaurant_name) : null,
        items: (row.items as Cart["items"]) ?? [],
        updatedAt: new Date(String(row.updated_at)).toISOString(),
      };
    }

    const store = readLocalStore();
    return store.carts[userId] ?? empty;
  },

  async saveCart(cart: Cart): Promise<Cart> {
    const next: Cart = {
      ...cart,
      updatedAt: new Date().toISOString(),
    };
    const pool = getPgPool();
    if (pool) {
      await ensurePgReady(pool);
      await pool.query(
        `INSERT INTO twiggy_carts (user_id, restaurant_id, restaurant_name, items, updated_at)
         VALUES ($1,$2,$3,$4::jsonb,$5)
         ON CONFLICT (user_id) DO UPDATE SET
           restaurant_id=EXCLUDED.restaurant_id,
           restaurant_name=EXCLUDED.restaurant_name,
           items=EXCLUDED.items,
           updated_at=EXCLUDED.updated_at`,
        [next.userId, next.restaurantId, next.restaurantName, JSON.stringify(next.items), next.updatedAt]
      );
      return next;
    }

    return withLocalStore((store) => {
      store.carts[next.userId] = next;
      return next;
    });
  },

  async saveConfirmation(conf: OrderConfirmation): Promise<void> {
    const pool = getPgPool();
    if (pool) {
      await ensurePgReady(pool);
      await pool.query(
        `INSERT INTO twiggy_confirmations (confirmation_id, user_id, restaurant_id, cart_hash, total, requires_high_value_confirmation, delivery_address, eta_minutes, created_at, expires_at, used)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
        [
          conf.confirmationId,
          conf.userId,
          conf.restaurantId,
          conf.cartHash,
          conf.total,
          conf.requiresHighValueConfirmation,
          conf.deliveryAddress,
          conf.etaMinutes,
          conf.createdAt,
          conf.expiresAt,
          conf.used,
        ]
      );
      return;
    }

    await withLocalStore((store) => {
      store.confirmations[conf.confirmationId] = conf;
    });
  },

  async getConfirmation(confirmationId: string): Promise<OrderConfirmation | null> {
    const pool = getPgPool();
    if (pool) {
      await ensurePgReady(pool);
      const res = await pool.query(
        `SELECT * FROM twiggy_confirmations WHERE confirmation_id = $1`,
        [confirmationId]
      );
      const row = res.rows[0];
      if (!row) return null;
      return {
        confirmationId: String(row.confirmation_id),
        userId: String(row.user_id),
        restaurantId: String(row.restaurant_id),
        cartHash: String(row.cart_hash),
        total: Number(row.total),
        requiresHighValueConfirmation: Boolean(row.requires_high_value_confirmation),
        deliveryAddress: String(row.delivery_address),
        etaMinutes: Number(row.eta_minutes),
        createdAt: Number(row.created_at),
        expiresAt: Number(row.expires_at),
        used: Boolean(row.used),
      };
    }

    const store = readLocalStore();
    return store.confirmations[confirmationId] ?? null;
  },

  async markConfirmationUsed(confirmationId: string): Promise<boolean> {
    const pool = getPgPool();
    if (pool) {
      await ensurePgReady(pool);
      const res = await pool.query(
        `UPDATE twiggy_confirmations SET used = TRUE WHERE confirmation_id = $1 AND used = FALSE RETURNING confirmation_id`,
        [confirmationId]
      );
      return (res.rowCount ?? 0) > 0;
    }
    return withLocalStore((store) => {
      const conf = store.confirmations[confirmationId];
      if (!conf || conf.used) return false;
      conf.used = true;
      return true;
    });
  },

  async createOrder(order: Order): Promise<Order> {
    const pool = getPgPool();
    if (pool) {
      await ensurePgReady(pool);
      await pool.query(
        `INSERT INTO twiggy_orders (id, user_id, restaurant_id, restaurant_name, restaurant_city, items, subtotal, delivery_fee, taxes, total, status, delivery_address, eta_minutes, placed_at, updated_at, timeline, cancellation_reason, payment_status, payment_method, payment_label, payment_txn_id, payment_gateway, checkout_url)
         VALUES ($1,$2,$3,$4,$5,$6::jsonb,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16::jsonb,$17,$18,$19,$20,$21,$22,$23)`,
        [
          order.id,
          order.userId,
          order.restaurantId,
          order.restaurantName,
          order.restaurantCity,
          JSON.stringify(order.items),
          order.subtotal,
          order.deliveryFee,
          order.taxes,
          order.total,
          order.status,
          order.deliveryAddress,
          order.etaMinutes,
          order.placedAt,
          order.updatedAt,
          JSON.stringify(order.timeline),
          order.cancellationReason ?? null,
          order.paymentStatus ?? "PENDING",
          order.paymentMethod ?? null,
          order.paymentLabel ?? null,
          order.paymentTxnId ?? null,
          order.paymentGateway ?? null,
          order.checkoutUrl ?? null,
        ]
      );
      return order;
    }

    return withLocalStore((store) => {
      store.orders[order.id] = order;
      const list = store.userOrderIds[order.userId] ?? [];
      list.unshift(order.id);
      store.userOrderIds[order.userId] = list;
      return order;
    });
  },

  async updateOrder(order: Order): Promise<Order> {
    const pool = getPgPool();
    if (pool) {
      await ensurePgReady(pool);
      await pool.query(
        `UPDATE twiggy_orders
         SET status=$2, updated_at=$3, timeline=$4::jsonb, cancellation_reason=$5,
             payment_status=$7, payment_method=$8, payment_label=$9, payment_txn_id=$10, payment_gateway=$11,
             refund_status=$12, refund_id=$13, refund_amount=$14, refund_idempotency_key=$15, refunded_at=$16
         WHERE id=$1 AND user_id=$6`,
        [
          order.id,
          order.status,
          order.updatedAt,
          JSON.stringify(order.timeline),
          order.cancellationReason ?? null,
          order.userId,
          order.paymentStatus ?? "PENDING",
          order.paymentMethod ?? null,
          order.paymentLabel ?? null,
          order.paymentTxnId ?? null,
          order.paymentGateway ?? null,
          order.refundStatus ?? "NONE",
          order.refundId ?? null,
          order.refundAmount ?? null,
          order.refundIdempotencyKey ?? null,
          order.refundedAt ?? null,
        ]
      );
      return order;
    }

    return withLocalStore((store) => {
      store.orders[order.id] = order;
      return order;
    });
  },

  async getOrder(userId: string, orderId: string): Promise<Order | null> {
    const pool = getPgPool();
    if (pool) {
      await ensurePgReady(pool);
      const res = await pool.query(
        `SELECT * FROM twiggy_orders WHERE id = $1 AND user_id = $2`,
        [orderId, userId]
      );
      return res.rows[0] ? mapPgOrder(res.rows[0]) : null;
    }
    const store = readLocalStore();
    const order = store.orders[orderId];
    if (!order || order.userId !== userId) return null;
    return order;
  },

  async listOrders(userId: string): Promise<Order[]> {
    const pool = getPgPool();
    if (pool) {
      await ensurePgReady(pool);
      const res = await pool.query(
        `SELECT * FROM twiggy_orders WHERE user_id = $1 ORDER BY placed_at DESC`,
        [userId]
      );
      return res.rows.map(mapPgOrder);
    }
    const store = readLocalStore();
    const ids = store.userOrderIds[userId] ?? [];
    return ids.map((id) => store.orders[id]).filter(Boolean);
  },

  async getOrderByIdGlobal(orderId: string): Promise<Order | null> {
    const pool = getPgPool();
    if (pool) {
      await ensurePgReady(pool);
      const res = await pool.query(`SELECT * FROM twiggy_orders WHERE id = $1`, [orderId]);
      return res.rows[0] ? mapPgOrder(res.rows[0]) : null;
    }
    const store = readLocalStore();
    return store.orders[orderId] ?? null;
  },

  async getOrderByPaymentTxnId(txnId: string): Promise<Order | null> {
    const pool = getPgPool();
    if (pool) {
      await ensurePgReady(pool);
      const res = await pool.query(`SELECT * FROM twiggy_orders WHERE payment_txn_id = $1`, [txnId]);
      return res.rows[0] ? mapPgOrder(res.rows[0]) : null;
    }
    const store = readLocalStore();
    return Object.values(store.orders).find((o) => o.paymentTxnId === txnId) ?? null;
  },

  /** Returns true if eventId is new and recorded, false if already processed (idempotent). */
  async markWebhookEventOnce(eventId: string, eventType: string): Promise<boolean> {
    const pool = getPgPool();
    if (pool) {
      await ensurePgReady(pool);
      const res = await pool.query(
        `INSERT INTO twiggy_webhook_events (event_id, event_type)
         VALUES ($1, $2)
         ON CONFLICT (event_id) DO NOTHING
         RETURNING event_id`,
        [eventId, eventType]
      );
      return (res.rowCount ?? 0) > 0;
    }

    return withLocalStore((store) => {
      if (!store.webhookEvents) store.webhookEvents = {};
      if (store.webhookEvents[eventId]) return false;
      store.webhookEvents[eventId] = `${eventType}:${new Date().toISOString()}`;
      return true;
    });
  },

  async saveGroupSession(group: GroupSession): Promise<GroupSession> {
    const pool = getPgPool();
    if (pool) {
      await ensurePgReady(pool);
      await pool.query(
        `INSERT INTO twiggy_groups (code, host_user_id, host_name, host_diet, host_allergens, city, restaurant_id, restaurant_name, items, status, created_at, expires_at)
         VALUES ($1,$2,$3,$4,$5::jsonb,$6,$7,$8,$9::jsonb,$10,$11,$12)
         ON CONFLICT (code) DO UPDATE SET
           restaurant_id=EXCLUDED.restaurant_id,
           restaurant_name=EXCLUDED.restaurant_name,
           items=EXCLUDED.items,
           status=EXCLUDED.status`,
        [
          group.code,
          group.hostUserId,
          group.hostName,
          group.hostDiet ?? "veg",
          JSON.stringify(group.hostAllergens ?? []),
          group.city,
          group.restaurantId,
          group.restaurantName,
          JSON.stringify(group.items),
          group.status,
          group.createdAt,
          group.expiresAt,
        ]
      );
      return group;
    }

    return withLocalStore((store) => {
      if (!store.groups) store.groups = {};
      store.groups[group.code] = group;
      return group;
    });
  },

  async getGroupSession(code: string): Promise<GroupSession | null> {
    const clean = code.trim().toUpperCase();
    const pool = getPgPool();
    if (pool) {
      await ensurePgReady(pool);
      const res = await pool.query(`SELECT * FROM twiggy_groups WHERE code = $1`, [clean]);
      const row = res.rows[0];
      if (!row) return null;
      return {
        code: String(row.code),
        hostUserId: String(row.host_user_id),
        hostName: String(row.host_name),
        hostDiet: row.host_diet ? normalizeDiet(String(row.host_diet)) : undefined,
        hostAllergens: Array.isArray(row.host_allergens) ? (row.host_allergens as string[]) : [],
        city: String(row.city),
        restaurantId: row.restaurant_id ? String(row.restaurant_id) : null,
        restaurantName: row.restaurant_name ? String(row.restaurant_name) : null,
        items: (row.items as GroupSession["items"]) ?? [],
        status: (String(row.status) as GroupSession["status"]) || "OPEN",
        createdAt: new Date(String(row.created_at)).toISOString(),
        expiresAt: new Date(String(row.expires_at)).toISOString(),
      };
    }

    const store = readLocalStore();
    return store.groups?.[clean] ?? null;
  },
};
