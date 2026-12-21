import { NextRequest, NextResponse } from "next/server";
import { CommerceError, previewOrder } from "@/lib/commerce";
import { authenticateRequest } from "@/lib/request-auth";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const user = await authenticateRequest(req);
  if (!user) return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });

  try {
    const preview = await previewOrder(user);
    return NextResponse.json(preview);
  } catch (err) {
    if (err instanceof CommerceError) {
      return NextResponse.json(
        { error: err.code, message: err.message, ...(err.details ?? {}) },
        { status: 400 }
      );
    }
    return NextResponse.json(
      { error: "PREVIEW_ERROR", message: err instanceof Error ? err.message : String(err) },
      { status: 500 }
    );
  }
}
