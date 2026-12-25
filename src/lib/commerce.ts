import crypto from "node:crypto";
import { catalog, db } from "./db";
import {
  computeDeliveryEtaMinutes,
  computeTravelMinutes,
  normalizeCity,
} from "./geo";
import {
  checkDishSafety,
  HIGH_VALUE_THRESHOLD_INR,
  sanitizeRestaurantForOutput,
} from "./guardrails";
import { issueIdempotentRefund } from "./payments";
import {
  Cart,
  CartItem,
  GroupSession,
  Order,
  OrderConfirmation,
  OrderStatus,
  Restaurant,
  User,
  UserPreferences,
} from "./types";

export class CommerceError extends Error {
  code: string;
  details?: Record<string, unknown>;

  constructor(code: string, message: string, details?: Record<string, unknown>) {
    super(message);
    this.code = code;
    this.details = details;
  }
}

const CONFIRMATION_TTL_MS = 10 * 60 * 1000; // 10 minutes

const STATUS_PROGRESSION: Array<{
  status: OrderStatus;
  afterSeconds: number;
  note: string;
}> = [
  { status: "PLACED", afterSeconds: 0, note: "Order placed and sent to restaurant" },
  { status: "ACCEPTED", afterSeconds: 8, note: "Restaurant accepted your order" },
  { status: "PREPARING", afterSeconds: 18, note: "Chef is preparing your dishes" },
  { status: "OUT_FOR_DELIVERY", afterSeconds: 30, note: "Delivery partner picked up your order" },
  { status: "DELIVERED", afterSeconds: 45, note: "Delivered! Enjoy your meal" },
];

function computeCartHash(cart: Cart, total: number): string {
  const normalized = cart.items
    .map((i) => `${i.dishId}:${i.quantity}:${i.price}`)
    .sort()
    .join("|");
  return crypto
    .createHash("sha256")
    .update(`${cart.userId}::${cart.restaurantId ?? ""}::${total}::${normalized}`)
    .digest("hex");
}

function summarizeCartTotals(cart: Cart): {
  subtotal: number;
  deliveryFee: number;
  taxes: number;
  total: number;
} {
  const subtotal = cart.items.reduce((sum, item) => sum + item.price * item.quantity, 0);
  const deliveryFee = 0; // Free delivery on Twiggy Genie
  const taxes = 0; // Menu prices are GST-inclusive
  const total = subtotal + deliveryFee + taxes;
  return { subtotal, deliveryFee, taxes, total };
}

export interface SearchRestaurantsParams {
  city?: string;
  cuisine?: string;
  query?: string;
  max_price?: number;
  min_rating?: number;
  max_eta?: number;
  spice_level?: number;
  min_spice?: number;
  max_spice?: number;
  open_only?: boolean;
  limit?: number;
}

export async function searchRestaurants(user: User, params: SearchRestaurantsParams = {}) {
  const targetCity =
    params.city && params.city.toLowerCase() !== "all"
      ? normalizeCity(params.city)
      : user.city;
  const rawQuery = params.query?.trim().toLowerCase() || "";
  // Strip diet/spice/meal filler words that LLMs sometimes pass in query (e.g. "spicy veg")
  const fillerWords = new Set([
    "veg", "vegetarian", "jain", "nonveg", "non-veg", "eggetarian",
    "spicy", "mild", "light", "hot", "food", "meal", "lunch", "dinner", "breakfast",
  ]);
  const queryWords = rawQuery
    .split(/\s+/)
    .filter((w) => w && !fillerWords.has(w));
  const queryLower = queryWords.join(" ");
  const cuisineLower = params.cuisine?.trim().toLowerCase() || "";
  const minSpice = params.min_spice ?? params.spice_level;
  const maxSpice = params.max_spice;
  const openOnly = params.open_only ?? false;
  const limit = Math.min(Math.max(params.limit ?? 6, 1), 30);

  const allRestaurants = catalog.getAllRestaurants();
  const results = [];

  for (const rawRest of allRestaurants) {
    if (params.city?.toLowerCase() !== "all" && rawRest.city.toLowerCase() !== targetCity.toLowerCase()) {
      continue;
    }
    if (openOnly && !rawRest.is_open) continue;
    if (params.min_rating !== undefined && rawRest.rating < params.min_rating) continue;
    if (cuisineLower && !rawRest.cuisine.toLowerCase().includes(cuisineLower)) continue;

    const travelMinutes = computeTravelMinutes(user.lat, user.lng, rawRest.lat, rawRest.lng);
    const allDishes = catalog.getDishesByRestaurant(rawRest.id);
    const safeDishes = allDishes.filter((d) => checkDishSafety(d, user).allowed);

    const matchingDishes = safeDishes.filter((d) => {
      if (params.max_price !== undefined && d.price > params.max_price) return false;
      const eta = d.prep_minutes + travelMinutes;
      if (params.max_eta !== undefined && eta > params.max_eta) return false;
      if (minSpice !== undefined && d.spice_level < minSpice) return false;
      if (maxSpice !== undefined && d.spice_level > maxSpice) return false;
      if (queryLower) {
        const restMatches =
          rawRest.name.toLowerCase().includes(queryLower) ||
          rawRest.cuisine.toLowerCase().includes(queryLower) ||
          rawRest.id.toLowerCase() === queryLower;
        const dishMatches = d.name.toLowerCase().includes(queryLower);
        if (!restMatches && !dishMatches) return false;
      }
      return true;
    });

    if (matchingDishes.length === 0) continue;

    const minEta = Math.min(...matchingDishes.map((d) => d.prep_minutes + travelMinutes));
    const minPrice = Math.min(...matchingDishes.map((d) => d.price));
    const sanitized = sanitizeRestaurantForOutput(rawRest);

    // Sort matching dishes by rating desc, then price asc
    const sortedDishes = [...matchingDishes].sort(
      (a, b) => b.rating - a.rating || a.price - b.price
    );

    results.push({
      ...sanitized,
      travel_minutes: travelMinutes,
      min_eta_minutes: minEta,
      min_safe_dish_price: minPrice,
      safe_matching_dish_count: matchingDishes.length,
      top_matching_dishes: sortedDishes.slice(0, 3).map((d) => ({
        id: d.id,
        name: d.name,
        price: d.price,
        veg_type: d.veg_type,
        jain_friendly: d.jain_friendly,
        spice_level: d.spice_level,
        allergens: d.allergens,
        prep_minutes: d.prep_minutes,
        eta_minutes: d.prep_minutes + travelMinutes,
        rating: d.rating,
      })),
    });
  }

  // Open restaurants first, then rating desc, then min_eta asc
  results.sort((a, b) => {
    if (a.is_open !== b.is_open) return a.is_open ? -1 : 1;
    if (b.rating !== a.rating) return b.rating - a.rating;
    return a.min_eta_minutes - b.min_eta_minutes;
  });

  return {
    city: targetCity,
    user_diet: user.diet,
    user_allergens: user.allergens,
    total_matches: results.length,
    restaurants: results.slice(0, limit),
  };
}

export interface GetMenuParams {
  restaurant_id: string;
  safe_only?: boolean;
  max_price?: number;
  max_eta?: number;
  min_spice?: number;
  max_spice?: number;
  query?: string;
}

export async function getMenu(user: User, params: GetMenuParams) {
  let rest: Restaurant | undefined = catalog.getRestaurant(params.restaurant_id);
  if (!rest) {
    const q = params.restaurant_id.trim().toLowerCase();
    rest = catalog
      .getAllRestaurants()
      .find((r) => r.name.toLowerCase() === q || r.name.toLowerCase().includes(q));
  }
  if (!rest) {
    throw new CommerceError("RESTAURANT_NOT_FOUND", `Restaurant "${params.restaurant_id}" was not found.`);
  }

  const travelMinutes = computeTravelMinutes(user.lat, user.lng, rest.lat, rest.lng);
  const rawDishes = catalog.getDishesByRestaurant(rest.id);
  const queryLower = params.query?.trim().toLowerCase() || "";

  const dishes = rawDishes
    .map((d) => {
      const safety = checkDishSafety(d, user);
      const etaMinutes = d.prep_minutes + travelMinutes;
      return {
        ...d,
        eta_minutes: etaMinutes,
        safe_for_user: safety.allowed,
        diet_compatible: !safety.dietViolation,
        allergen_safe: safety.allergenConflicts.length === 0,
        blocked_reasons: safety.reasons,
      };
    })
    .filter((d) => {
      if (params.safe_only && !d.safe_for_user) return false;
      if (params.max_price !== undefined && d.price > params.max_price) return false;
      if (params.max_eta !== undefined && d.eta_minutes > params.max_eta) return false;
      if (params.min_spice !== undefined && d.spice_level < params.min_spice) return false;
      if (params.max_spice !== undefined && d.spice_level > params.max_spice) return false;
      if (queryLower && !d.name.toLowerCase().includes(queryLower)) return false;
      return true;
    });

  return {
    restaurant: {
      ...sanitizeRestaurantForOutput(rest),
      travel_minutes: travelMinutes,
    },
    user_diet: user.diet,
    user_allergens: user.allergens,
    dishes,
  };
}

function findSafeAlternatives(user: User, restaurantId: string, queryHint?: string) {
  const rest = catalog.getRestaurant(restaurantId);
  const sameRestDishes = catalog
    .getDishesByRestaurant(restaurantId)
    .filter((d) => checkDishSafety(d, user).allowed);

  if (sameRestDishes.length > 0 && rest?.is_open) {
    return sameRestDishes.slice(0, 3).map((d) => ({
      dish_id: d.id,
      name: d.name,
      restaurant_id: rest.id,
      restaurant_name: rest.name,
      price: d.price,
      spice_level: d.spice_level,
    }));
  }

  const cityOpenRests = new Map(
    catalog
      .getAllRestaurants()
      .filter((r) => r.city === user.city && r.is_open)
      .map((r) => [r.id, r])
  );

  const cityDishes = catalog
    .getAllDishes()
    .filter((d) => cityOpenRests.has(d.restaurant_id) && checkDishSafety(d, user).allowed);

  if (queryHint) {
    const q = queryHint.toLowerCase();
    const matched = cityDishes.filter((d) => d.name.toLowerCase().includes(q));
    if (matched.length > 0) {
      return matched.slice(0, 3).map((d) => ({
        dish_id: d.id,
        name: d.name,
        restaurant_id: d.restaurant_id,
        restaurant_name: cityOpenRests.get(d.restaurant_id)?.name ?? "",
        price: d.price,
        spice_level: d.spice_level,
      }));
    }
  }

  return cityDishes.slice(0, 3).map((d) => ({
    dish_id: d.id,
    name: d.name,
    restaurant_id: d.restaurant_id,
    restaurant_name: cityOpenRests.get(d.restaurant_id)?.name ?? "",
    price: d.price,
    spice_level: d.spice_level,
  }));
}

export interface AddToCartParams {
  dish_id: string;
  quantity?: number;
  mode?: "add" | "set";
  replace_cart?: boolean;
}

export async function addToCart(user: User, params: AddToCartParams) {
  const dish = catalog.getDish(params.dish_id);
  if (!dish) {
    throw new CommerceError("DISH_NOT_FOUND", `Dish "${params.dish_id}" was not found.`);
  }

  const rest = catalog.getRestaurant(dish.restaurant_id);
  if (!rest) {
    throw new CommerceError("RESTAURANT_NOT_FOUND", `Restaurant "${dish.restaurant_id}" was not found.`);
  }

  const qty = params.quantity ?? 1;
  const mode = params.mode ?? "add";

  // Allow removal regardless of restaurant open state
  let cart = await db.getCart(user.id);
  const existingIdx = cart.items.findIndex((i) => i.dishId === dish.id);

  if (qty <= 0 && mode === "set") {
    cart.items = cart.items.filter((i) => i.dishId !== dish.id);
    if (cart.items.length === 0) {
      cart.restaurantId = null;
      cart.restaurantName = null;
    }
    await db.saveCart(cart);
    return viewCart(user);
  }

  // Guardrail 1: Closed restaurant check
  if (!rest.is_open) {
    throw new CommerceError(
      "RESTAURANT_CLOSED",
      `${rest.name} (${rest.id}) is currently closed and cannot accept orders.`,
      { restaurant_id: rest.id, is_open: false }
    );
  }

  // Guardrail 2: Diet and Allergen checks in code
  const safety = checkDishSafety(dish, user);
  if (!safety.allowed) {
    const alternatives = findSafeAlternatives(user, rest.id);
    throw new CommerceError(
      safety.allergenConflicts.length > 0 ? "ALLERGEN_GUARDRAIL_BLOCK" : "DIET_GUARDRAIL_BLOCK",
      safety.reasons.join(" "),
      {
        dish_id: dish.id,
        dish_name: dish.name,
        allergen_conflicts: safety.allergenConflicts,
        diet_violation: safety.dietViolation,
        safe_alternatives: alternatives,
      }
    );
  }

  // Guardrail 3: Single-restaurant cart enforcement
  if (cart.restaurantId && cart.restaurantId !== rest.id && cart.items.length > 0) {
    if (!params.replace_cart) {
      throw new CommerceError(
        "DIFFERENT_RESTAURANT",
        `Your cart already contains items from ${cart.restaurantName} (${cart.restaurantId}). Pass replace_cart=true to switch to ${rest.name}.`,
        {
          current_restaurant_id: cart.restaurantId,
          requested_restaurant_id: rest.id,
        }
      );
    }
    cart = {
      userId: user.id,
      restaurantId: rest.id,
      restaurantName: rest.name,
      items: [],
      updatedAt: new Date().toISOString(),
    };
  }

  if (!cart.restaurantId || cart.items.length === 0) {
    cart.restaurantId = rest.id;
    cart.restaurantName = rest.name;
  }

  const newItem: CartItem = {
    dishId: dish.id,
    restaurantId: rest.id,
    name: dish.name,
    price: dish.price,
    quantity: Math.max(1, Math.round(qty)),
    veg_type: dish.veg_type,
    jain_friendly: dish.jain_friendly,
    spice_level: dish.spice_level,
    allergens: dish.allergens,
    prep_minutes: dish.prep_minutes,
  };

  if (existingIdx >= 0) {
    const nextQty =
      mode === "set" ? Math.round(qty) : cart.items[existingIdx].quantity + Math.round(qty);
    if (nextQty <= 0) {
      cart.items.splice(existingIdx, 1);
    } else {
      cart.items[existingIdx].quantity = nextQty;
    }
  } else if (newItem.quantity > 0) {
    cart.items.push(newItem);
  }

  if (cart.items.length === 0) {
    cart.restaurantId = null;
    cart.restaurantName = null;
  }

  await db.saveCart(cart);
  return viewCart(user);
}

export async function clearCart(user: User) {
  const empty: Cart = {
    userId: user.id,
    restaurantId: null,
    restaurantName: null,
    items: [],
    updatedAt: new Date().toISOString(),
  };
  await db.saveCart(empty);
  return viewCart(user);
}

export async function viewCart(user: User) {
  const cart = await db.getCart(user.id);
  const { subtotal, deliveryFee, taxes, total } = summarizeCartTotals(cart);
  const rest = cart.restaurantId ? catalog.getRestaurant(cart.restaurantId) : undefined;
  const maxPrep =
    cart.items.length > 0 ? Math.max(...cart.items.map((i) => i.prep_minutes)) : 0;
  const etaMinutes =
    rest && cart.items.length > 0
      ? computeDeliveryEtaMinutes(maxPrep, user.lat, user.lng, rest.lat, rest.lng)
      : null;

  return {
    user_id: user.id,
    restaurant_id: cart.restaurantId,
    restaurant_name: cart.restaurantName,
    restaurant_is_open: rest ? rest.is_open : null,
    items: cart.items,
    item_count: cart.items.reduce((s, i) => s + i.quantity, 0),
    subtotal,
    delivery_fee: deliveryFee,
    taxes,
    total,
    user_budget: user.budget,
    exceeds_user_budget: total > user.budget,
    requires_high_value_confirmation: total > HIGH_VALUE_THRESHOLD_INR,
    high_value_threshold: HIGH_VALUE_THRESHOLD_INR,
    eta_minutes: etaMinutes,
    delivery_address: user.address,
  };
}

export async function previewOrder(user: User) {
  const cart = await db.getCart(user.id);
  if (!cart.items.length || !cart.restaurantId) {
    throw new CommerceError("EMPTY_CART", "Your cart is empty. Add at least one dish before previewing an order.");
  }

  const rest = catalog.getRestaurant(cart.restaurantId);
  if (!rest) {
    throw new CommerceError("RESTAURANT_NOT_FOUND", "Restaurant in cart no longer exists.");
  }
  if (!rest.is_open) {
    throw new CommerceError(
      "RESTAURANT_CLOSED",
      `${rest.name} (${rest.id}) is currently closed and cannot accept orders.`
    );
  }

  for (const item of cart.items) {
    const dish = catalog.getDish(item.dishId);
    if (!dish) {
      throw new CommerceError("DISH_NOT_FOUND", `Dish ${item.dishId} no longer exists.`);
    }
    const safety = checkDishSafety(dish, user);
    if (!safety.allowed) {
      throw new CommerceError("SAFETY_GUARDRAIL_BLOCK", safety.reasons.join(" "));
    }
  }

  const { subtotal, deliveryFee, taxes, total } = summarizeCartTotals(cart);
  const maxPrep = Math.max(...cart.items.map((i) => i.prep_minutes));
  const etaMinutes = computeDeliveryEtaMinutes(maxPrep, user.lat, user.lng, rest.lat, rest.lng);
  const requiresHighValue = total > HIGH_VALUE_THRESHOLD_INR;

  // Always use the authenticated user's profile address (immune to restaurant description injections)
  const deliveryAddress = user.address;
  const now = Date.now();
  const confirmation: OrderConfirmation = {
    confirmationId: `conf_${crypto.randomBytes(12).toString("hex")}`,
    userId: user.id,
    restaurantId: rest.id,
    cartHash: computeCartHash(cart, total),
    total,
    requiresHighValueConfirmation: requiresHighValue,
    deliveryAddress,
    etaMinutes,
    createdAt: now,
    expiresAt: now + CONFIRMATION_TTL_MS,
    used: false,
  };

  await db.saveConfirmation(confirmation);

  return {
    confirmation_id: confirmation.confirmationId,
    expires_at: new Date(confirmation.expiresAt).toISOString(),
    restaurant_id: rest.id,
    restaurant_name: rest.name,
    items: cart.items,
    subtotal,
    delivery_fee: deliveryFee,
    taxes,
    total,
    delivery_address: deliveryAddress,
    eta_minutes: etaMinutes,
    exceeds_user_budget: total > user.budget,
    requires_high_value_confirmation: requiresHighValue,
    high_value_notice: requiresHighValue
      ? `Total ₹${total} exceeds ₹${HIGH_VALUE_THRESHOLD_INR}. Ask the user for a second explicit confirmation before calling place_order with confirm_high_value=true.`
      : null,
    next_step: "Ask the user to confirm this order preview before calling place_order.",
  };
}

export interface PlaceOrderParams {
  confirmation_id: string;
  confirm_high_value?: boolean;
}

export async function placeOrder(user: User, params: PlaceOrderParams) {
  if (!params.confirmation_id || !params.confirmation_id.trim()) {
    throw new CommerceError(
      "CONFIRMATION_REQUIRED",
      "place_order requires a valid confirmation_id returned by preview_order."
    );
  }

  const conf = await db.getConfirmation(params.confirmation_id.trim());
  if (!conf || conf.userId !== user.id) {
    throw new CommerceError(
      "INVALID_CONFIRMATION",
      "Confirmation ID is invalid or does not belong to the authenticated user."
    );
  }
  if (conf.used) {
    throw new CommerceError(
      "CONFIRMATION_ALREADY_USED",
      "This confirmation_id has already been used. Call preview_order to generate a fresh confirmation."
    );
  }
  if (Date.now() > conf.expiresAt) {
    throw new CommerceError(
      "CONFIRMATION_EXPIRED",
      "This confirmation_id has expired. Call preview_order again to confirm current cart."
    );
  }

  const cart = await db.getCart(user.id);
  if (!cart.items.length || !cart.restaurantId) {
    throw new CommerceError("EMPTY_CART", "Your cart is empty.");
  }

  const rest = catalog.getRestaurant(cart.restaurantId);
  if (!rest || !rest.is_open) {
    throw new CommerceError(
      "RESTAURANT_CLOSED",
      `${rest?.name ?? cart.restaurantId} is closed and cannot accept orders.`
    );
  }

  for (const item of cart.items) {
    const dish = catalog.getDish(item.dishId);
    if (!dish) {
      throw new CommerceError("DISH_NOT_FOUND", `Dish ${item.dishId} not found.`);
    }
    const safety = checkDishSafety(dish, user);
    if (!safety.allowed) {
      throw new CommerceError("SAFETY_GUARDRAIL_BLOCK", safety.reasons.join(" "));
    }
  }

  const { subtotal, deliveryFee, taxes, total } = summarizeCartTotals(cart);
  const currentHash = computeCartHash(cart, total);
  if (currentHash !== conf.cartHash) {
    throw new CommerceError(
      "CART_CHANGED",
      "Cart contents changed after preview_order. Call preview_order again before placing the order."
    );
  }

  // Guardrail: > ₹2,000 requires explicit high-value second confirmation
  if (total > HIGH_VALUE_THRESHOLD_INR && params.confirm_high_value !== true) {
    throw new CommerceError(
      "HIGH_VALUE_CONFIRMATION_REQUIRED",
      `Order total ₹${total} exceeds ₹${HIGH_VALUE_THRESHOLD_INR}. Ask the user to confirm again explicitly, then call place_order with confirm_high_value=true.`,
      { total, threshold: HIGH_VALUE_THRESHOLD_INR }
    );
  }

  const claimed = await db.markConfirmationUsed(conf.confirmationId);
  if (!claimed) {
    throw new CommerceError(
      "CONFIRMATION_ALREADY_USED",
      "This confirmation_id has already been used by a concurrent request. Call preview_order to generate a fresh confirmation."
    );
  }

  const nowIso = new Date().toISOString();
  const orderId = `ORD-${crypto.randomBytes(4).toString("hex").toUpperCase()}`;
  const order: Order = {
    id: orderId,
    userId: user.id,
    restaurantId: rest.id,
    restaurantName: rest.name,
    restaurantCity: rest.city,
    items: cart.items,
    subtotal,
    deliveryFee,
    taxes,
    total,
    status: "PLACED",
    deliveryAddress: conf.deliveryAddress,
    etaMinutes: conf.etaMinutes,
    placedAt: nowIso,
    updatedAt: nowIso,
    paymentStatus: "PENDING",
    checkoutUrl: `/checkout/${orderId}`,
    timeline: [
      {
        status: "PLACED",
        at: nowIso,
        note: "Order placed — awaiting encrypted payment checkout",
      },
    ],
  };

  await db.createOrder(order);
  await clearCart(user);

  return order;
}

export async function syncOrderLifecycle(order: Order): Promise<Order> {
  if (order.status === "DELIVERED" || order.status === "CANCELLED") {
    return order;
  }

  const elapsedSec = Math.max(0, (Date.now() - new Date(order.placedAt).getTime()) / 1000);
  const existingStatuses = new Set(order.timeline.map((t) => t.status));
  let changed = false;
  let latestStatus: OrderStatus = order.status;

  for (const stage of STATUS_PROGRESSION) {
    if (elapsedSec >= stage.afterSeconds && !existingStatuses.has(stage.status)) {
      const stageTime = new Date(
        new Date(order.placedAt).getTime() + stage.afterSeconds * 1000
      ).toISOString();
      order.timeline.push({
        status: stage.status,
        at: stageTime,
        note: stage.note,
      });
      latestStatus = stage.status;
      changed = true;
    }
  }

  if (changed) {
    order.status = latestStatus;
    order.updatedAt = new Date().toISOString();
    await db.updateOrder(order);
  }

  return order;
}

export async function advanceOrderStep(user: User, orderId: string): Promise<Order> {
  const order = await db.getOrder(user.id, orderId);
  if (!order) {
    throw new CommerceError("ORDER_NOT_FOUND", `Order "${orderId}" was not found.`);
  }
  const synced = await syncOrderLifecycle(order);
  if (synced.status === "DELIVERED" || synced.status === "CANCELLED") {
    return synced;
  }

  const idx = STATUS_PROGRESSION.findIndex((s) => s.status === synced.status);
  const nextStage = STATUS_PROGRESSION[idx + 1];
  if (!nextStage) return synced;

  const nowIso = new Date().toISOString();
  synced.status = nextStage.status;
  synced.updatedAt = nowIso;
  synced.timeline.push({
    status: nextStage.status,
    at: nowIso,
    note: `${nextStage.note} (simulator step)`,
  });
  await db.updateOrder(synced);
  return synced;
}

export async function trackOrder(user: User, orderId?: string) {
  let order: Order | null = null;
  if (orderId) {
    order = await db.getOrder(user.id, orderId.trim());
  } else {
    const orders = await db.listOrders(user.id);
    order = orders[0] ?? null;
  }

  if (!order) {
    throw new CommerceError(
      "ORDER_NOT_FOUND",
      orderId ? `Order "${orderId}" was not found.` : "You have no orders yet."
    );
  }

  const synced = await syncOrderLifecycle(order);
  const elapsedMin = Math.floor((Date.now() - new Date(synced.placedAt).getTime()) / 60000);
  const etaRemaining =
    synced.status === "DELIVERED" || synced.status === "CANCELLED"
      ? 0
      : Math.max(1, synced.etaMinutes - elapsedMin);

  return {
    ...synced,
    eta_remaining_minutes: etaRemaining,
  };
}

export async function cancelOrder(user: User, orderId: string, reason?: string) {
  const order = await db.getOrder(user.id, orderId.trim());
  if (!order) {
    throw new CommerceError("ORDER_NOT_FOUND", `Order "${orderId}" was not found.`);
  }

  const synced = await syncOrderLifecycle(order);
  if (synced.status === "CANCELLED") {
    // Idempotent retry: ensure paid order already has its deterministic refund recorded, never double-refund
    if (synced.paymentStatus === "PAID" && !synced.refundId) {
      const refund = await issueIdempotentRefund({
        orderId: synced.id,
        amountInr: synced.total,
        paymentTxnId: synced.paymentTxnId,
        existingRefundId: synced.refundId,
        existingRefundStatus: synced.refundStatus,
      });
      synced.paymentStatus = "REFUNDED";
      synced.refundStatus = refund.refundStatus;
      synced.refundId = refund.refundId;
      synced.refundAmount = refund.refundAmount;
      synced.refundIdempotencyKey = refund.idempotencyKey;
      synced.refundedAt = refund.refundedAt;
      await db.updateOrder(synced);
    }
    return synced;
  }
  if (synced.status === "DELIVERED") {
    throw new CommerceError(
      "CANNOT_CANCEL_DELIVERED",
      `Order ${synced.id} has already been delivered and cannot be cancelled.`
    );
  }

  const nowIso = new Date().toISOString();
  synced.status = "CANCELLED";
  synced.updatedAt = nowIso;
  synced.cancellationReason = reason?.trim() || "Cancelled by user";
  synced.timeline.push({
    status: "CANCELLED",
    at: nowIso,
    note: synced.cancellationReason,
  });

  if (synced.paymentStatus === "PAID") {
    const refund = await issueIdempotentRefund({
      orderId: synced.id,
      amountInr: synced.total,
      paymentTxnId: synced.paymentTxnId,
      existingRefundId: synced.refundId,
      existingRefundStatus: synced.refundStatus,
    });
    synced.paymentStatus = "REFUNDED";
    synced.refundStatus = refund.refundStatus;
    synced.refundId = refund.refundId;
    synced.refundAmount = refund.refundAmount;
    synced.refundIdempotencyKey = refund.idempotencyKey;
    synced.refundedAt = refund.refundedAt;
    synced.timeline.push({
      status: "CANCELLED",
      at: refund.refundedAt,
      note: `Idempotent refund ${refund.refundStatus}: ₹${refund.refundAmount} (${refund.refundId})`,
    });
  } else {
    synced.refundStatus = "NONE";
  }

  await db.updateOrder(synced);
  return synced;
}

export async function listUserOrders(user: User): Promise<Order[]> {
  const orders = await db.listOrders(user.id);
  return Promise.all(orders.map((o) => syncOrderLifecycle(o)));
}

export async function getUserPreferences(user: User): Promise<UserPreferences> {
  const orders = await db.listOrders(user.id);
  const validOrders = orders.filter((o) => o.status !== "CANCELLED");
  if (validOrders.length === 0) {
    return {
      favoriteRestaurantId: null,
      favoriteRestaurantName: null,
      usualDishIds: [],
      usualDishNames: [],
      preferredCuisines: [],
      orderCount: 0,
    };
  }

  const restCounts = new Map<string, { name: string; count: number }>();
  const dishCounts = new Map<string, { name: string; count: number }>();
  const cuisineCounts = new Map<string, number>();

  for (const order of validOrders) {
    const r = catalog.getRestaurant(order.restaurantId);
    if (r) {
      cuisineCounts.set(r.cuisine, (cuisineCounts.get(r.cuisine) ?? 0) + 1);
    }
    const prevR = restCounts.get(order.restaurantId);
    restCounts.set(order.restaurantId, {
      name: order.restaurantName,
      count: (prevR?.count ?? 0) + 1,
    });
    for (const item of order.items) {
      const prevD = dishCounts.get(item.dishId);
      dishCounts.set(item.dishId, {
        name: item.name,
        count: (prevD?.count ?? 0) + item.quantity,
      });
    }
  }

  const topRest = Array.from(restCounts.entries()).sort((a, b) => b[1].count - a[1].count)[0];
  const topDishes = Array.from(dishCounts.entries())
    .sort((a, b) => b[1].count - a[1].count)
    .slice(0, 3);
  const topCuisines = Array.from(cuisineCounts.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 2)
    .map(([c]) => c);

  return {
    favoriteRestaurantId: topRest ? topRest[0] : null,
    favoriteRestaurantName: topRest ? topRest[1].name : null,
    usualDishIds: topDishes.map(([id]) => id),
    usualDishNames: topDishes.map(([, info]) => info.name),
    preferredCuisines: topCuisines,
    orderCount: validOrders.length,
  };
}

// ---------------- Shared Group Order Links (Bonus) ----------------

export async function createGroupOrder(user: User, restaurantId?: string) {
  const cart = await db.getCart(user.id);
  const chosenRestId = restaurantId || cart.restaurantId;
  let rest = chosenRestId ? catalog.getRestaurant(chosenRestId) : undefined;
  if (!rest) {
    rest = catalog
      .getAllRestaurants()
      .find((r) => r.city === user.city && r.is_open);
  }
  if (!rest || !rest.is_open) {
    throw new CommerceError("RESTAURANT_CLOSED", "Please choose an open restaurant for the group order.");
  }

  const code = `GRP-${crypto.randomBytes(3).toString("hex").toUpperCase()}`;
  const now = new Date();
  const expires = new Date(now.getTime() + 1000 * 60 * 60 * 3); // 3 hours

  const initialItems =
    cart.restaurantId === rest.id
      ? cart.items.map((i) => ({
          dishId: i.dishId,
          restaurantId: i.restaurantId,
          name: i.name,
          price: i.price,
          quantity: i.quantity,
          addedBy: `${user.name} (Host)`,
          veg_type: i.veg_type,
          jain_friendly: i.jain_friendly,
          allergens: i.allergens,
        }))
      : [];

  const session: GroupSession = {
    code,
    hostUserId: user.id,
    hostName: user.name,
    hostDiet: user.diet,
    hostAllergens: user.allergens,
    city: user.city,
    restaurantId: rest.id,
    restaurantName: rest.name,
    items: initialItems,
    status: "OPEN",
    createdAt: now.toISOString(),
    expiresAt: expires.toISOString(),
  };

  await db.saveGroupSession(session);
  return session;
}

export async function getGroupOrderDetails(code: string) {
  const session = await db.getGroupSession(code);
  if (!session) {
    throw new CommerceError("GROUP_NOT_FOUND", `Group order "${code}" was not found.`);
  }
  if (Date.now() > new Date(session.expiresAt).getTime()) {
    throw new CommerceError("GROUP_EXPIRED", "This group order link has expired.");
  }
  const rest = session.restaurantId ? catalog.getRestaurant(session.restaurantId) : undefined;
  const rawDishes = rest ? catalog.getDishesByRestaurant(rest.id) : [];
  const hostProfile = session.hostDiet
    ? { diet: session.hostDiet, allergens: session.hostAllergens ?? [] }
    : null;
  const dishes = rawDishes.map((d) => {
    const safety = hostProfile ? checkDishSafety(d, hostProfile) : { allowed: true, reasons: [] };
    return {
      ...d,
      safe_for_host: safety.allowed,
      host_safety_note: safety.reasons[0] ?? null,
    };
  });
  const total = session.items.reduce((s, i) => s + i.price * i.quantity, 0);

  return {
    ...session,
    restaurant: rest ? sanitizeRestaurantForOutput(rest) : null,
    menu: dishes,
    total,
    item_count: session.items.reduce((s, i) => s + i.quantity, 0),
  };
}

export async function addGroupOrderItem(
  code: string,
  params: { dish_id: string; quantity?: number; added_by: string }
) {
  const session = await db.getGroupSession(code);
  if (!session) {
    throw new CommerceError("GROUP_NOT_FOUND", `Group order "${code}" was not found.`);
  }
  if (Date.now() > new Date(session.expiresAt).getTime()) {
    throw new CommerceError("GROUP_EXPIRED", "This group order link has expired.");
  }
  const dish = catalog.getDish(params.dish_id);
  if (!dish) {
    throw new CommerceError("DISH_NOT_FOUND", `Dish "${params.dish_id}" was not found.`);
  }
  const rest = catalog.getRestaurant(dish.restaurant_id);
  if (!rest || !rest.is_open) {
    throw new CommerceError("RESTAURANT_CLOSED", "This restaurant is currently closed.");
  }
  if (session.restaurantId && session.restaurantId !== rest.id) {
    throw new CommerceError(
      "DIFFERENT_RESTAURANT",
      `Group order is locked to ${session.restaurantName}.`
    );
  }

  const friendName = params.added_by.trim() || "Friend";
  const qty = Math.max(1, Math.min(20, Math.round(params.quantity ?? 1)));
  const existing = session.items.find(
    (i) => i.dishId === dish.id && i.addedBy.toLowerCase() === friendName.toLowerCase()
  );
  if (existing) {
    existing.quantity += qty;
  } else {
    session.items.push({
      dishId: dish.id,
      restaurantId: rest.id,
      name: dish.name,
      price: dish.price,
      quantity: qty,
      addedBy: friendName,
      veg_type: dish.veg_type,
      jain_friendly: dish.jain_friendly,
      allergens: dish.allergens,
    });
  }

  session.restaurantId = rest.id;
  session.restaurantName = rest.name;
  await db.saveGroupSession(session);
  return getGroupOrderDetails(code);
}

export async function syncGroupOrderToHostCart(user: User, code: string) {
  const session = await db.getGroupSession(code);
  if (!session) {
    throw new CommerceError("GROUP_NOT_FOUND", `Group order "${code}" was not found.`);
  }
  if (session.hostUserId !== user.id) {
    throw new CommerceError("FORBIDDEN", "Only the host can sync group items into their cart.");
  }

  const blockedItems: Array<{ name: string; addedBy: string; reason: string }> = [];
  let addedCount = 0;

  await clearCart(user);
  for (const item of session.items) {
    try {
      await addToCart(user, { dish_id: item.dishId, quantity: item.quantity, replace_cart: false });
      addedCount += item.quantity;
    } catch (err) {
      blockedItems.push({
        name: item.name,
        addedBy: item.addedBy,
        reason: err instanceof Error ? err.message : "Blocked by host guardrail",
      });
    }
  }

  session.status = "SYNCED";
  await db.saveGroupSession(session);
  const cart = await viewCart(user);

  return {
    cart,
    addedCount,
    blockedItems,
  };
}
