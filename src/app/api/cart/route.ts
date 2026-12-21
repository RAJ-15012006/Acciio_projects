import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { addToCart, clearCart, CommerceError, viewCart } from "@/lib/commerce";
import { authenticateRequest } from "@/lib/request-auth";

export const dynamic = "force-dynamic";

const CartMutationSchema = z.object({
  dish_id: z.string(),
  quantity: z.number().int().min(0).max(50).optional().default(1),
  mode: z.enum(["add", "set"]).optional().default("add"),
  replace_cart: z.boolean().optional().default(false),
});

export async function GET(req: NextRequest) {
  const user = await authenticateRequest(req);
  if (!user) return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });
  const cart = await viewCart(user);
  return NextResponse.json(cart);
}

export async function POST(req: NextRequest) {
  const user = await authenticateRequest(req);
  if (!user) return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });

  try {
    const body = await req.json().catch(() => null);
    const parsed = CartMutationSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "INVALID_CART_REQUEST", details: parsed.error.flatten() },
        { status: 400 }
      );
    }
    const cart = await addToCart(user, parsed.data);
    return NextResponse.json(cart);
  } catch (err) {
    if (err instanceof CommerceError) {
      return NextResponse.json(
        { error: err.code, message: err.message, ...(err.details ?? {}) },
        { status: 400 }
      );
    }
    return NextResponse.json(
      { error: "CART_ERROR", message: err instanceof Error ? err.message : String(err) },
      { status: 500 }
    );
  }
}

export async function PATCH(req: NextRequest) {
  return POST(req);
}

export async function DELETE(req: NextRequest) {
  const user = await authenticateRequest(req);
  if (!user) return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });
  const cart = await clearCart(user);
  return NextResponse.json(cart);
}
