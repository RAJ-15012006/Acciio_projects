import { NextRequest, NextResponse } from "next/server";
import { CommerceError, syncGroupOrderToHostCart } from "@/lib/commerce";
import { authenticateRequest } from "@/lib/request-auth";

export const dynamic = "force-dynamic";

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ code: string }> }
) {
  const user = await authenticateRequest(req);
  if (!user) return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });

  try {
    const { code } = await context.params;
    const result = await syncGroupOrderToHostCart(user, code);
    return NextResponse.json(result);
  } catch (err) {
    if (err instanceof CommerceError) {
      return NextResponse.json({ error: err.code, message: err.message }, { status: 400 });
    }
    return NextResponse.json(
      { error: "GROUP_SYNC_ERROR", message: err instanceof Error ? err.message : String(err) },
      { status: 500 }
    );
  }
}
