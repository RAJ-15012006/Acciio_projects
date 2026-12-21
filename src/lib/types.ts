export type DietType = "veg" | "jain" | "eggetarian" | "nonveg";

export type VegType = "veg" | "egg" | "nonveg";

export type Allergen =
  | "peanut"
  | "tree_nut"
  | "dairy"
  | "gluten"
  | "soy"
  | "shellfish"
  | "egg"
  | string;

export type OrderStatus =
  | "PLACED"
  | "ACCEPTED"
  | "PREPARING"
  | "OUT_FOR_DELIVERY"
  | "DELIVERED"
  | "CANCELLED";

export interface User {
  id: string;
  email: string;
  name: string;
  passwordHash: string;
  diet: DietType;
  allergens: Allergen[];
  city: string;
  address: string;
  lat: number;
  lng: number;
  budget: number;
  isEvalUser?: boolean;
  createdAt: string;
}

export type PublicUser = Omit<User, "passwordHash">;

export interface Restaurant {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  description: string;
  lat: number;
  lng: number;
  rating: number;
  open_hours: string;
  is_open: boolean;
  price_band: number;
}

export interface Dish {
  id: string;
  restaurant_id: string;
  name: string;
  veg_type: VegType;
  jain_friendly: boolean;
  spice_level: number;
  allergens: Allergen[];
  price: number;
  prep_minutes: number;
  rating: number;
}

export interface CartItem {
  dishId: string;
  restaurantId: string;
  name: string;
  price: number;
  quantity: number;
  veg_type: VegType;
  jain_friendly: boolean;
  spice_level: number;
  allergens: Allergen[];
  prep_minutes: number;
}

export interface Cart {
  userId: string;
  restaurantId: string | null;
  restaurantName: string | null;
  items: CartItem[];
  updatedAt: string;
}

export interface OrderConfirmation {
  confirmationId: string;
  userId: string;
  restaurantId: string;
  cartHash: string;
  total: number;
  requiresHighValueConfirmation: boolean;
  deliveryAddress: string;
  etaMinutes: number;
  createdAt: number;
  expiresAt: number;
  used: boolean;
}

export interface OrderTimelineEntry {
  status: OrderStatus;
  at: string;
  note: string;
}

export type PaymentMethod = "upi" | "card" | "netbanking" | "wallet" | "cod";

export type PaymentStatus = "PENDING" | "PAID" | "COD_DUE" | "FAILED" | "REFUNDED";

export type RefundStatus = "NONE" | "PENDING" | "PROCESSED" | "FAILED";

export interface Order {
  id: string;
  userId: string;
  restaurantId: string;
  restaurantName: string;
  restaurantCity: string;
  items: CartItem[];
  subtotal: number;
  deliveryFee: number;
  taxes: number;
  total: number;
  status: OrderStatus;
  deliveryAddress: string;
  etaMinutes: number;
  placedAt: string;
  updatedAt: string;
  timeline: OrderTimelineEntry[];
  cancellationReason?: string;
  paymentStatus?: PaymentStatus;
  paymentMethod?: PaymentMethod;
  paymentLabel?: string;
  paymentTxnId?: string;
  paymentGateway?: "razorpay" | "twiggy-e2e-razorpay-sandbox";
  checkoutUrl?: string;
  refundStatus?: RefundStatus;
  refundId?: string;
  refundAmount?: number;
  refundIdempotencyKey?: string;
  refundedAt?: string;
}

export interface ToolTraceEvent {
  id: string;
  tool: string;
  args: Record<string, unknown>;
  status: "running" | "success" | "blocked" | "error";
  durationMs?: number;
  summary?: string;
  guardrailTriggered?: string;
  result?: unknown;
}

export interface UserPreferences {
  favoriteRestaurantId: string | null;
  favoriteRestaurantName: string | null;
  usualDishIds: string[];
  usualDishNames: string[];
  preferredCuisines: string[];
  orderCount: number;
}

export interface GroupOrderItem {
  dishId: string;
  restaurantId: string;
  name: string;
  price: number;
  quantity: number;
  addedBy: string;
  veg_type: VegType;
  jain_friendly: boolean;
  allergens: Allergen[];
}

export interface GroupSession {
  code: string;
  hostUserId: string;
  hostName: string;
  hostDiet?: DietType;
  hostAllergens?: Allergen[];
  city: string;
  restaurantId: string | null;
  restaurantName: string | null;
  items: GroupOrderItem[];
  status: "OPEN" | "SYNCED";
  createdAt: string;
  expiresAt: string;
}
