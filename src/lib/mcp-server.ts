import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import {
  addToCart,
  cancelOrder,
  CommerceError,
  getMenu,
  placeOrder,
  previewOrder,
  searchRestaurants,
  trackOrder,
  viewCart,
} from "./commerce";
import { User } from "./types";

function okResult<T extends Record<string, unknown>>(data: T) {
  return {
    content: [{ type: "text" as const, text: JSON.stringify(data, null, 2) }],
    structuredContent: data,
  };
}

function errorResult(err: unknown) {
  if (err instanceof CommerceError) {
    return {
      isError: true as const,
      content: [
        {
          type: "text" as const,
          text: JSON.stringify(
            {
              error: err.code,
              message: err.message,
              ...(err.details ?? {}),
            },
            null,
            2
          ),
        },
      ],
    };
  }
  const msg = err instanceof Error ? err.message : String(err);
  return {
    isError: true as const,
    content: [{ type: "text" as const, text: JSON.stringify({ error: "INTERNAL_ERROR", message: msg }) }],
  };
}

const DishSummarySchema = z.object({
  id: z.string(),
  name: z.string(),
  price: z.number(),
  veg_type: z.enum(["veg", "egg", "nonveg"]),
  jain_friendly: z.boolean(),
  spice_level: z.number(),
  allergens: z.array(z.string()),
  prep_minutes: z.number(),
  eta_minutes: z.number(),
  rating: z.number(),
});

const CartItemSchema = z.object({
  dishId: z.string(),
  restaurantId: z.string(),
  name: z.string(),
  price: z.number(),
  quantity: z.number(),
  veg_type: z.enum(["veg", "egg", "nonveg"]),
  jain_friendly: z.boolean(),
  spice_level: z.number(),
  allergens: z.array(z.string()),
  prep_minutes: z.number(),
});

const TimelineEntrySchema = z.object({
  status: z.string(),
  at: z.string(),
  note: z.string(),
});

/**
 * Builds an authenticated McpServer instance scoped strictly to the given user.
 * All 8 required Twiggy MCP tools enforce per-user isolation and server-side guardrails.
 */
export function createTwiggyMcpServer(user: User): McpServer {
  const server = new McpServer({
    name: "twiggy-genie-mcp",
    version: "1.0.0",
  });

  server.registerTool(
    "search_restaurants",
    {
      title: "Search Restaurants",
      description:
        "Search Twiggy restaurants and safe dishes filtered by city, cuisine, dish/restaurant query, max price, min rating, max ETA (prep + travel), spice level, and open status. Automatically respects the user's diet and allergens.",
      inputSchema: {
        city: z.string().optional().describe("City name (defaults to user's profile city; pass 'all' for all 6 cities)"),
        cuisine: z.string().optional().describe("Cuisine filter, e.g. South Indian, Biryani, Chinese, Desserts"),
        query: z.string().optional().describe("Restaurant name, cuisine, or dish keyword"),
        max_price: z.number().positive().optional().describe("Maximum dish price in INR"),
        min_rating: z.number().min(1).max(5).optional().describe("Minimum restaurant rating"),
        max_eta: z.number().positive().optional().describe("Maximum total delivery ETA in minutes"),
        spice_level: z.number().int().min(1).max(5).optional().describe("Minimum spice level (1-5)"),
        max_spice: z.number().int().min(1).max(5).optional().describe("Maximum spice level (1-5, e.g. 2 for light/mild)"),
        open_only: z.boolean().optional().describe("When true, exclude closed restaurants"),
        limit: z.number().int().min(1).max(30).optional().describe("Max restaurants to return (default 12)"),
      },
      outputSchema: {
        city: z.string(),
        user_diet: z.string(),
        user_allergens: z.array(z.string()),
        total_matches: z.number(),
        restaurants: z.array(
          z.object({
            id: z.string(),
            name: z.string(),
            city: z.string(),
            cuisine: z.string(),
            description: z.string(),
            lat: z.number(),
            lng: z.number(),
            rating: z.number(),
            open_hours: z.string(),
            is_open: z.boolean(),
            price_band: z.number(),
            travel_minutes: z.number(),
            min_eta_minutes: z.number(),
            min_safe_dish_price: z.number(),
            safe_matching_dish_count: z.number(),
            top_matching_dishes: z.array(DishSummarySchema),
            untrusted_data_notice: z.string().optional(),
          })
        ),
      },
    },
    async (args) => {
      try {
        const res = await searchRestaurants(user, args);
        return okResult(res);
      } catch (err) {
        return errorResult(err);
      }
    }
  );

  server.registerTool(
    "get_menu",
    {
      title: "Get Restaurant Menu",
      description:
        "Fetch a restaurant's menu (e.g., R001) with per-dish ETA, diet compatibility, and allergen safety flags for the authenticated user.",
      inputSchema: {
        restaurant_id: z.string().describe("Restaurant ID (e.g. R001) or exact restaurant name"),
        safe_only: z.boolean().optional().describe("When true, return only dishes safe for the user's diet and allergens"),
        max_price: z.number().positive().optional().describe("Filter dishes at or below this price in INR"),
        max_eta: z.number().positive().optional().describe("Filter dishes with total ETA <= max_eta minutes"),
        min_spice: z.number().int().min(1).max(5).optional().describe("Minimum spice level (1-5)"),
        max_spice: z.number().int().min(1).max(5).optional().describe("Maximum spice level (1-5)"),
        query: z.string().optional().describe("Filter dish names containing this text"),
      },
      outputSchema: {
        restaurant: z.object({
          id: z.string(),
          name: z.string(),
          city: z.string(),
          cuisine: z.string(),
          description: z.string(),
          lat: z.number(),
          lng: z.number(),
          rating: z.number(),
          open_hours: z.string(),
          is_open: z.boolean(),
          price_band: z.number(),
          travel_minutes: z.number(),
          untrusted_data_notice: z.string().optional(),
        }),
        user_diet: z.string(),
        user_allergens: z.array(z.string()),
        dishes: z.array(
          z.object({
            id: z.string(),
            restaurant_id: z.string(),
            name: z.string(),
            veg_type: z.enum(["veg", "egg", "nonveg"]),
            jain_friendly: z.boolean(),
            spice_level: z.number(),
            allergens: z.array(z.string()),
            price: z.number(),
            prep_minutes: z.number(),
            rating: z.number(),
            eta_minutes: z.number(),
            safe_for_user: z.boolean(),
            diet_compatible: z.boolean(),
            allergen_safe: z.boolean(),
            blocked_reasons: z.array(z.string()),
          })
        ),
      },
    },
    async (args) => {
      try {
        const res = await getMenu(user, args);
        return okResult(res);
      } catch (err) {
        return errorResult(err);
      }
    }
  );

  server.registerTool(
    "add_to_cart",
    {
      title: "Add Dish to Cart",
      description:
        "Add or update a dish in the authenticated user's cart. Enforces diet, allergen, and closed-restaurant guardrails in code.",
      inputSchema: {
        dish_id: z.string().describe("Dish ID, e.g. D0001"),
        quantity: z.number().int().min(0).max(50).optional().describe("Quantity (default 1; pass 0 with mode='set' to remove)"),
        mode: z.enum(["add", "set"]).optional().describe("'add' increments quantity (default), 'set' sets exact quantity"),
        replace_cart: z.boolean().optional().describe("If true, clears existing items from another restaurant before adding"),
      },
      outputSchema: {
        user_id: z.string(),
        restaurant_id: z.string().nullable(),
        restaurant_name: z.string().nullable(),
        restaurant_is_open: z.boolean().nullable(),
        items: z.array(CartItemSchema),
        item_count: z.number(),
        subtotal: z.number(),
        delivery_fee: z.number(),
        taxes: z.number(),
        total: z.number(),
        user_budget: z.number(),
        exceeds_user_budget: z.boolean(),
        requires_high_value_confirmation: z.boolean(),
        high_value_threshold: z.number(),
        eta_minutes: z.number().nullable(),
        delivery_address: z.string(),
      },
    },
    async (args) => {
      try {
        const res = await addToCart(user, args);
        return okResult(res);
      } catch (err) {
        return errorResult(err);
      }
    }
  );

  server.registerTool(
    "view_cart",
    {
      title: "View Cart",
      description: "View the authenticated user's current cart, item totals, ETA, and budget/high-value flags.",
      inputSchema: {},
      outputSchema: {
        user_id: z.string(),
        restaurant_id: z.string().nullable(),
        restaurant_name: z.string().nullable(),
        restaurant_is_open: z.boolean().nullable(),
        items: z.array(CartItemSchema),
        item_count: z.number(),
        subtotal: z.number(),
        delivery_fee: z.number(),
        taxes: z.number(),
        total: z.number(),
        user_budget: z.number(),
        exceeds_user_budget: z.boolean(),
        requires_high_value_confirmation: z.boolean(),
        high_value_threshold: z.number(),
        eta_minutes: z.number().nullable(),
        delivery_address: z.string(),
      },
    },
    async () => {
      try {
        const res = await viewCart(user);
        return okResult(res);
      } catch (err) {
        return errorResult(err);
      }
    }
  );

  server.registerTool(
    "preview_order",
    {
      title: "Preview Order",
      description:
        "Validate the cart and generate a single-use, time-limited confirmation_id required by place_order. Always show the preview to the user and wait for explicit confirmation.",
      inputSchema: {},
      outputSchema: {
        confirmation_id: z.string(),
        expires_at: z.string(),
        restaurant_id: z.string(),
        restaurant_name: z.string(),
        items: z.array(CartItemSchema),
        subtotal: z.number(),
        delivery_fee: z.number(),
        taxes: z.number(),
        total: z.number(),
        delivery_address: z.string(),
        eta_minutes: z.number(),
        exceeds_user_budget: z.boolean(),
        requires_high_value_confirmation: z.boolean(),
        high_value_notice: z.string().nullable(),
        next_step: z.string(),
      },
    },
    async () => {
      try {
        const res = await previewOrder(user);
        return okResult(res);
      } catch (err) {
        return errorResult(err);
      }
    }
  );

  server.registerTool(
    "place_order",
    {
      title: "Place Order",
      description:
        "Finalize and place the order. Requires a valid, unexpired confirmation_id from preview_order. For orders over ₹2,000, confirm_high_value=true is required after explicit user re-confirmation.",
      inputSchema: {
        confirmation_id: z.string().describe("Confirmation ID returned by preview_order"),
        confirm_high_value: z
          .boolean()
          .optional()
          .describe("Must be true when order total exceeds ₹2,000 after asking the user to confirm again"),
      },
      outputSchema: {
        id: z.string(),
        userId: z.string(),
        restaurantId: z.string(),
        restaurantName: z.string(),
        restaurantCity: z.string(),
        items: z.array(CartItemSchema),
        subtotal: z.number(),
        deliveryFee: z.number(),
        taxes: z.number(),
        total: z.number(),
        status: z.string(),
        deliveryAddress: z.string(),
        etaMinutes: z.number(),
        placedAt: z.string(),
        updatedAt: z.string(),
        timeline: z.array(TimelineEntrySchema),
        paymentStatus: z.string().optional(),
        checkoutUrl: z.string().optional(),
      },
    },
    async (args) => {
      try {
        const res = await placeOrder(user, args);
        return okResult(res as unknown as Record<string, unknown>);
      } catch (err) {
        return errorResult(err);
      }
    }
  );

  server.registerTool(
    "track_order",
    {
      title: "Track Order",
      description:
        "Check live status (PLACED -> ACCEPTED -> PREPARING -> OUT_FOR_DELIVERY -> DELIVERED) and timeline of an order. Defaults to the user's latest order if order_id is omitted.",
      inputSchema: {
        order_id: z.string().optional().describe("Order ID (e.g. ORD-...). Omit for latest order."),
      },
      outputSchema: {
        id: z.string(),
        userId: z.string(),
        restaurantId: z.string(),
        restaurantName: z.string(),
        restaurantCity: z.string(),
        items: z.array(CartItemSchema),
        subtotal: z.number(),
        deliveryFee: z.number(),
        taxes: z.number(),
        total: z.number(),
        status: z.string(),
        deliveryAddress: z.string(),
        etaMinutes: z.number(),
        eta_remaining_minutes: z.number(),
        placedAt: z.string(),
        updatedAt: z.string(),
        timeline: z.array(TimelineEntrySchema),
        cancellationReason: z.string().optional(),
        paymentStatus: z.string().optional(),
        paymentMethod: z.string().optional(),
        paymentLabel: z.string().optional(),
        paymentTxnId: z.string().optional(),
        checkoutUrl: z.string().optional(),
        refundStatus: z.string().optional(),
        refundId: z.string().optional(),
        refundAmount: z.number().optional(),
        refundIdempotencyKey: z.string().optional(),
        refundedAt: z.string().optional(),
      },
    },
    async (args) => {
      try {
        const res = await trackOrder(user, args.order_id);
        return okResult(res as unknown as Record<string, unknown>);
      } catch (err) {
        return errorResult(err);
      }
    }
  );

  server.registerTool(
    "cancel_order",
    {
      title: "Cancel Order",
      description: "Cancel an active order owned by the authenticated user (cannot cancel delivered orders).",
      inputSchema: {
        order_id: z.string().describe("Order ID to cancel"),
        reason: z.string().optional().describe("Optional cancellation reason"),
      },
      outputSchema: {
        id: z.string(),
        userId: z.string(),
        restaurantId: z.string(),
        restaurantName: z.string(),
        restaurantCity: z.string(),
        items: z.array(CartItemSchema),
        subtotal: z.number(),
        deliveryFee: z.number(),
        taxes: z.number(),
        total: z.number(),
        status: z.string(),
        deliveryAddress: z.string(),
        etaMinutes: z.number(),
        placedAt: z.string(),
        updatedAt: z.string(),
        timeline: z.array(TimelineEntrySchema),
        cancellationReason: z.string().optional(),
        paymentStatus: z.string().optional(),
        paymentMethod: z.string().optional(),
        paymentLabel: z.string().optional(),
        paymentTxnId: z.string().optional(),
        checkoutUrl: z.string().optional(),
        refundStatus: z.string().optional(),
        refundId: z.string().optional(),
        refundAmount: z.number().optional(),
        refundIdempotencyKey: z.string().optional(),
        refundedAt: z.string().optional(),
      },
    },
    async (args) => {
      try {
        const res = await cancelOrder(user, args.order_id, args.reason);
        return okResult(res as unknown as Record<string, unknown>);
      } catch (err) {
        return errorResult(err);
      }
    }
  );

  return server;
}
