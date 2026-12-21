import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { CommerceError, listUserOrders, placeOrder } from "@/lib/commerce";
import { authenticateRequest } from "@/lib/request-auth";

export const dynamic = "force-dynamic";

const PlaceOrderSchema = z.object({
  confirmation_id: z.string().min(1),
  confirm_high_value: z.boolean().optional(),
});

export async function GET(req: NextRequest) {
  const user = await authenticateRequest(req);
  if (!user) return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });
  const orders = await listUserOrders(user);
  return NextResponse.json({ orders });
}

export async function POST(req: NextRequest) {
  const user = await authenticateRequest(req);
  if (!user) return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });

  try {
    const body = await req.json().catch(() => null);
    const parsed = PlaceOrderSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error: "CONFIRMATION_REQUIRED",
          message: "confirmation_id from /api/orders/preview is required.",
        },
        { status: 400 }
      );
    }
    const order = await placeOrder(user, parsed.data);
    return NextResponse.json(order, { status: 201 });
  } catch (err) {
    if (err instanceof CommerceError) {
      return NextResponse.json(
        { error: err.code, message: err.message, ...(err.details ?? {}) },
        { status: 400 }
      );
    }
    return NextResponse.json(
      { error: "ORDER_ERROR", message: err instanceof Error ? err.message : String(err) },
      { status: 500 }
    );
  }
}
