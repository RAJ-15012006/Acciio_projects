import { NextRequest, NextResponse } from "next/server";
import { CommerceError, createGroupOrder } from "@/lib/commerce";
import { authenticateRequest } from "@/lib/request-auth";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const user = await authenticateRequest(req);
  if (!user) return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });

  try {
    const body = await req.json().catch(() => ({}));
    const session = await createGroupOrder(
      user,
      typeof body?.restaurant_id === "string" ? body.restaurant_id : undefined
    );
    return NextResponse.json(
      {
        ...session,
        shareUrl: `/group/${session.code}`,
      },
      { status: 201 }
    );
  } catch (err) {
    if (err instanceof CommerceError) {
      return NextResponse.json({ error: err.code, message: err.message }, { status: 400 });
    }
    return NextResponse.json(
      { error: "GROUP_CREATE_ERROR", message: err instanceof Error ? err.message : String(err) },
      { status: 500 }
    );
  }
}
