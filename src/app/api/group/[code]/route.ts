import { NextRequest, NextResponse } from "next/server";
import { CommerceError, getGroupOrderDetails } from "@/lib/commerce";

export const dynamic = "force-dynamic";

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ code: string }> }
) {
  try {
    const { code } = await context.params;
    const details = await getGroupOrderDetails(code);
    return NextResponse.json(details);
  } catch (err) {
    if (err instanceof CommerceError) {
      return NextResponse.json(
        { error: err.code, message: err.message },
        { status: err.code === "GROUP_NOT_FOUND" ? 404 : 400 }
      );
    }
    return NextResponse.json(
      { error: "GROUP_ERROR", message: err instanceof Error ? err.message : String(err) },
      { status: 500 }
    );
  }
}
