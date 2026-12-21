import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { toPublicUser } from "@/lib/auth";
import { getUserPreferences } from "@/lib/commerce";
import { db } from "@/lib/db";
import { normalizeDiet } from "@/lib/guardrails";
import { authenticateRequest } from "@/lib/request-auth";

export const dynamic = "force-dynamic";

const UpdateProfileSchema = z.object({
  name: z.string().min(1).max(80).optional(),
  diet: z.string().optional(),
  allergens: z.array(z.string()).optional(),
  city: z.string().optional(),
  address: z.string().min(3).max(200).optional(),
  budget: z.number().positive().max(50000).optional(),
});

export async function GET(req: NextRequest) {
  const user = await authenticateRequest(req);
  if (!user) {
    return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });
  }
  const preferences = await getUserPreferences(user);
  return NextResponse.json({ user: toPublicUser(user), preferences });
}

export async function PATCH(req: NextRequest) {
  const user = await authenticateRequest(req);
  if (!user) {
    return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });
  }

  const body = await req.json().catch(() => null);
  const parsed = UpdateProfileSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "INVALID_PROFILE", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const updated = await db.updateUserProfile(user.id, {
    ...parsed.data,
    diet: parsed.data.diet ? normalizeDiet(parsed.data.diet) : undefined,
  });
  if (!updated) {
    return NextResponse.json({ error: "USER_NOT_FOUND" }, { status: 404 });
  }

  const preferences = await getUserPreferences(updated);
  return NextResponse.json({ user: toPublicUser(updated), preferences });
}
