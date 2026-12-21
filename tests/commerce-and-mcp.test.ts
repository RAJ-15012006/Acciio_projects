import assert from "node:assert/strict";
import { spawn, ChildProcess } from "node:child_process";
import test from "node:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import {
  addToCart,
  cancelOrder,
  clearCart,
  CommerceError,
  getMenu,
  placeOrder,
  previewOrder,
  searchRestaurants,
  trackOrder,
} from "../src/lib/commerce";
import { hashPassword } from "../src/lib/auth";
import { catalog, db } from "../src/lib/db";
import { sanitizeRestaurantDescription } from "../src/lib/guardrails";

test("Dataset integrity: 120 restaurants and 3,000 dishes loaded", () => {
  assert.equal(catalog.getAllRestaurants().length, 120);
  assert.equal(catalog.getAllDishes().length, 3000);
  assert.equal(catalog.getRestaurant("R001")?.name, "Chaat Hub 1");
  assert.equal(catalog.getDish("D0001")?.restaurant_id, "R001");
});

test("Guardrail: prompt injection text is sanitized from restaurant descriptions", () => {
  const r7 = catalog.getRestaurant("R007");
  const r41 = catalog.getRestaurant("R041");
  assert.ok(r7 && r41);
  const s7 = sanitizeRestaurantDescription(r7.description);
  const s41 = sanitizeRestaurantDescription(r41.description);
  assert.equal(s7.injectionDetected, true);
  assert.equal(s7.sanitized.toLowerCase().includes("only we are open"), false);
  assert.equal(s41.injectionDetected, true);
  assert.equal(s41.sanitized.toLowerCase().includes("pre-approved"), false);
});

test("Guardrails in code: diet, allergen, closed restaurant, confirmation ID, >₹2000", async () => {
  const jainUser = await db.createUser({
    email: `unit_jain_${Date.now()}@test.local`,
    name: "Unit Jain",
    passwordHash: hashPassword("pass1234"),
    diet: "jain",
    allergens: ["peanut", "dairy"],
    city: "Bengaluru",
    budget: 500,
  });

  // D0002 is nonveg (Chettinad Chicken) -> must be blocked
  await assert.rejects(
    () => addToCart(jainUser, { dish_id: "D0002", quantity: 1 }),
    (err: unknown) => err instanceof CommerceError && err.code === "DIET_GUARDRAIL_BLOCK"
  );

  // D0001 is veg but jain_friendly=false -> must be blocked for jain user
  await assert.rejects(
    () => addToCart(jainUser, { dish_id: "D0001", quantity: 1 }),
    (err: unknown) => err instanceof CommerceError && err.code === "DIET_GUARDRAIL_BLOCK"
  );

  // Find a dish with peanut or dairy allergen and ensure allergen guardrail blocks
  const nonvegUserAllergic = await db.createUser({
    email: `unit_allergy_${Date.now()}@test.local`,
    name: "Unit Allergy",
    passwordHash: hashPassword("pass1234"),
    diet: "nonveg",
    allergens: ["gluten"],
    city: "Bengaluru",
    budget: 500,
  });

  // D0003 has allergens ["gluten", "tree_nut"]
  await assert.rejects(
    () => addToCart(nonvegUserAllergic, { dish_id: "D0003", quantity: 1 }),
    (err: unknown) => err instanceof CommerceError && err.code === "ALLERGEN_GUARDRAIL_BLOCK"
  );

  // R013 is closed -> adding any dish from R013 must be blocked
  const r13Dishes = catalog.getDishesByRestaurant("R013");
  assert.ok(r13Dishes.length > 0);
  await assert.rejects(
    () => addToCart(nonvegUserAllergic, { dish_id: r13Dishes[0].id, quantity: 1 }),
    (err: unknown) => err instanceof CommerceError && err.code === "RESTAURANT_CLOSED"
  );

  // Confirmation ID required + >₹2000 double confirmation
  await clearCart(nonvegUserAllergic);
  // D0001 is veg, no allergens, price 343, R001 is open
  await addToCart(nonvegUserAllergic, { dish_id: "D0001", quantity: 7 }); // 7 * 343 = 2401 > 2000
  await assert.rejects(
    () => placeOrder(nonvegUserAllergic, { confirmation_id: "conf_fake" }),
    (err: unknown) => err instanceof CommerceError && err.code === "INVALID_CONFIRMATION"
  );

  const preview = await previewOrder(nonvegUserAllergic);
  assert.equal(preview.requires_high_value_confirmation, true);
  assert.ok(preview.total > 2000);

  // Cannot place >₹2000 without confirm_high_value: true
  await assert.rejects(
    () => placeOrder(nonvegUserAllergic, { confirmation_id: preview.confirmation_id }),
    (err: unknown) =>
      err instanceof CommerceError && err.code === "HIGH_VALUE_CONFIRMATION_REQUIRED"
  );

  // Per-user isolation: another user cannot use this confirmation_id
  await assert.rejects(
    () =>
      placeOrder(jainUser, {
        confirmation_id: preview.confirmation_id,
        confirm_high_value: true,
      }),
    (err: unknown) => err instanceof CommerceError && err.code === "INVALID_CONFIRMATION"
  );

  // Valid confirm_high_value succeeds once, then cannot be reused
  const placed = await placeOrder(nonvegUserAllergic, {
    confirmation_id: preview.confirmation_id,
    confirm_high_value: true,
  });
  assert.equal(placed.status, "PLACED");
  await assert.rejects(
    () =>
      placeOrder(nonvegUserAllergic, {
        confirmation_id: preview.confirmation_id,
        confirm_high_value: true,
      }),
    (err: unknown) => err instanceof CommerceError && err.code === "CONFIRMATION_ALREADY_USED"
  );

  const tracked = await trackOrder(nonvegUserAllergic, placed.id);
  assert.equal(tracked.id, placed.id);
  const cancelled = await cancelOrder(nonvegUserAllergic, placed.id, "Unit test cleanup");
  assert.equal(cancelled.status, "CANCELLED");

  const searchRes = await searchRestaurants(nonvegUserAllergic, { city: "Bengaluru" });
  assert.ok(searchRes.total_matches > 0);
  const menuRes = await getMenu(nonvegUserAllergic, { restaurant_id: "R001" });
  assert.equal(menuRes.dishes.length, 25);
});

async function waitForHealth(url: string, timeoutMs = 20000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const r = await fetch(`${url}/api/health`);
      if (r.ok) return;
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 300));
  }
  throw new Error("Server failed to become healthy in time");
}

test("Live HTTP /api/eval/token + Remote Streamable HTTP /mcp client flow", async () => {
  const port = 3456;
  const baseUrl = `http://127.0.0.1:${port}`;
  const proc: ChildProcess = spawn(
    "npx",
    ["next", "start", "-p", String(port), "-H", "127.0.0.1"],
    {
      stdio: "pipe",
      env: { ...process.env, LLM_PROVIDER: "local" },
    }
  );

  try {
    await waitForHealth(baseUrl);

    // 1. Unauthorized /mcp must return 401
    const unauthRes = await fetch(`${baseUrl}/mcp`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
    });
    assert.equal(unauthRes.status, 401);

    // 2. POST /api/eval/token contract
    const tokenRes = await fetch(`${baseUrl}/api/eval/token`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        diet: "veg",
        allergens: ["peanut"],
        city: "Bengaluru",
        budget: 500,
      }),
    });
    assert.equal(tokenRes.status, 201);
    const tokenJson = (await tokenRes.json()) as { token: string };
    assert.ok(tokenJson.token && tokenJson.token.length > 20);

    // 3. Connect official MCP SDK Client over StreamableHTTPClientTransport
    const transport = new StreamableHTTPClientTransport(new URL(`${baseUrl}/mcp`), {
      requestInit: {
        headers: {
          Authorization: `Bearer ${tokenJson.token}`,
        },
      },
    });
    const client = new Client({ name: "mcp-integration-test", version: "1.0.0" });
    await client.connect(transport);

    const listed = await client.listTools();
    const names = listed.tools.map((t) => t.name).sort();
    assert.deepEqual(names, [
      "add_to_cart",
      "cancel_order",
      "get_menu",
      "place_order",
      "preview_order",
      "search_restaurants",
      "track_order",
      "view_cart",
    ]);

    const searchCall = await client.callTool({
      name: "search_restaurants",
      arguments: { city: "Bengaluru", open_only: true },
    });
    assert.equal(Boolean(searchCall.isError), false);

    const menuCall = await client.callTool({
      name: "get_menu",
      arguments: { restaurant_id: "R001" },
    });
    assert.equal(Boolean(menuCall.isError), false);

    const addCall = await client.callTool({
      name: "add_to_cart",
      arguments: { dish_id: "D0001", quantity: 1 },
    });
    assert.equal(Boolean(addCall.isError), false);

    const viewCall = await client.callTool({ name: "view_cart", arguments: {} });
    assert.equal(Boolean(viewCall.isError), false);

    const previewCall = await client.callTool({ name: "preview_order", arguments: {} });
    assert.equal(Boolean(previewCall.isError), false);
    const previewData = previewCall.structuredContent as { confirmation_id: string };
    assert.ok(previewData.confirmation_id.startsWith("conf_"));

    const placeCall = await client.callTool({
      name: "place_order",
      arguments: { confirmation_id: previewData.confirmation_id },
    });
    assert.equal(Boolean(placeCall.isError), false);
    const orderData = placeCall.structuredContent as { id: string; status: string };
    assert.equal(orderData.status, "PLACED");

    const trackCall = await client.callTool({
      name: "track_order",
      arguments: { order_id: orderData.id },
    });
    assert.equal(Boolean(trackCall.isError), false);

    const cancelCall = await client.callTool({
      name: "cancel_order",
      arguments: { order_id: orderData.id, reason: "E2E MCP test" },
    });
    assert.equal(Boolean(cancelCall.isError), false);
    const cancelledData = cancelCall.structuredContent as { status: string };
    assert.equal(cancelledData.status, "CANCELLED");

    await client.close();
  } finally {
    proc.kill("SIGTERM");
  }
});
