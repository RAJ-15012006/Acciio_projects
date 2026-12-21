import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import {
  hashPassword,
  SESSION_COOKIE_NAME,
  signAuthToken,
  toPublicUser,
} from "@/lib/auth";
import { db } from "@/lib/db";

const SignupSchema = z.object({
  email: z.string().email(),
  password: z.string().min(6),
  name: z.string().min(1).max(80),
  diet: z.string().optional().default("veg"),
  allergens: z.array(z.string()).optional().default([]),
  city: z.string().optional().default("Bengaluru"),
  address: z.string().optional(),
  budget: z.number().positive().optional().default(500),
});

export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => null);
    const parsed = SignupSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "INVALID_INPUT", message: "Please provide valid email, password (6+ chars), and name." },
        { status: 400 }
      );
    }

    const existing = await db.getUserByEmail(parsed.data.email);
    if (existing) {
      return NextResponse.json(
        { error: "EMAIL_EXISTS", message: "An account with this email already exists." },
        { status: 409 }
      );
    }

    const user = await db.createUser({
      email: parsed.data.email,
      name: parsed.data.name,
      passwordHash: hashPassword(parsed.data.password),
      diet: parsed.data.diet,
      allergens: parsed.data.allergens,
      city: parsed.data.city,
      address: parsed.data.address,
      budget: parsed.data.budget,
    });

    const token = signAuthToken(user.id);
    const res = NextResponse.json({ token, user: toPublicUser(user) }, { status: 201 });
    res.cookies.set(SESSION_COOKIE_NAME, token, {
      httpOnly: true,
      sameSite: "lax",
      path: "/",
      maxAge: 60 * 60 * 24 * 30,
    });
    return res;
  } catch (err) {
    return NextResponse.json(
      { error: "SIGNUP_FAILED", message: err instanceof Error ? err.message : String(err) },
      { status: 500 }
    );
  }
}
