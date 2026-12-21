import { NextRequest, NextResponse } from "next/server";
import { signAuthToken, toPublicUser } from "@/lib/auth";
import { getUserPreferences } from "@/lib/commerce";
import { authenticateRequest } from "@/lib/request-auth";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const user = await authenticateRequest(req);
  if (!user) {
    return NextResponse.json({ user: null, token: null }, { status: 200 });
  }
  const preferences = await getUserPreferences(user);
  const token = signAuthToken(user.id);
  return NextResponse.json({
    user: toPublicUser(user),
    token,
    preferences,
  });
}
