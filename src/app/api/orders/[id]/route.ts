import { NextRequest, NextResponse } from "next/server";
import { CommerceError, trackOrder } from "@/lib/commerce";
import { authenticateRequest } from "@/lib/request-auth";

export const dynamic = "force-dynamic";

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const user = await authenticateRequest(req);
  if (!user) return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });

  try {
    const { id } = await context.params;
    const order = await trackOrder(user, id);
    return NextResponse.json(order);
  } catch (err) {
    if (err instanceof CommerceError) {
      return NextResponse.json(
        { error: err.code, message: err.message },
        { status: err.code === "ORDER_NOT_FOUND" ? 404 : 400 }
      );
    }
    return NextResponse.json(
      { error: "TRACK_ERROR", message: err instanceof Error ? err.message : String(err) },
      { status: 500 }
    );
  }
}
