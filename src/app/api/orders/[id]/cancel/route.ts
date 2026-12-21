import { NextRequest, NextResponse } from "next/server";
import { cancelOrder, CommerceError } from "@/lib/commerce";
import { authenticateRequest } from "@/lib/request-auth";

export const dynamic = "force-dynamic";

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const user = await authenticateRequest(req);
  if (!user) return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });

  try {
    const { id } = await context.params;
    const body = await req.json().catch(() => ({}));
    const order = await cancelOrder(user, id, typeof body?.reason === "string" ? body.reason : undefined);
    return NextResponse.json(order);
  } catch (err) {
    if (err instanceof CommerceError) {
      return NextResponse.json(
        { error: err.code, message: err.message },
        { status: err.code === "ORDER_NOT_FOUND" ? 404 : 400 }
      );
    }
    return NextResponse.json(
      { error: "CANCEL_ERROR", message: err instanceof Error ? err.message : String(err) },
      { status: 500 }
    );
  }
}
