import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { hashPassword, signAuthToken, toPublicUser } from "@/lib/auth";
import { db } from "@/lib/db";

export const dynamic = "force-dynamic";

const EvalTokenSchema = z.object({
  diet: z.string().optional().default("veg"),
  allergens: z.array(z.string()).optional().default([]),
  city: z.string().optional().default("Bengaluru"),
  budget: z.number().positive().optional().default(500),
  name: z.string().optional(),
  address: z.string().optional(),
});

export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}));
    const parsed = EvalTokenSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "INVALID_PAYLOAD", details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const { diet, allergens, city, budget, name, address } = parsed.data;
    const uniqueId = crypto.randomBytes(6).toString("hex");
    const email = `eval_${uniqueId}@eval.twiggy.local`;
    const user = await db.createUser({
      email,
      name: name || `Eval User (${diet})`,
      passwordHash: hashPassword(crypto.randomBytes(16).toString("hex")),
      diet,
      allergens,
      city,
      address,
      budget,
      isEvalUser: true,
    });

    const token = signAuthToken(user.id);
    return NextResponse.json(
      {
        token,
        user: toPublicUser(user),
      },
      { status: 201 }
    );
  } catch (err) {
    return NextResponse.json(
      { error: "EVAL_TOKEN_ERROR", message: err instanceof Error ? err.message : String(err) },
      { status: 500 }
    );
  }
}
