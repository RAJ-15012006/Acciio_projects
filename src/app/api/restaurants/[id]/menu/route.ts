import { NextRequest, NextResponse } from "next/server";
import { CommerceError, getMenu } from "@/lib/commerce";
import { getCityCenter } from "@/lib/geo";
import { authenticateRequest } from "@/lib/request-auth";
import { User } from "@/lib/types";

export const dynamic = "force-dynamic";

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const authed = await authenticateRequest(req);
    const sp = req.nextUrl.searchParams;
    const center = getCityCenter("Bengaluru");

    const effectiveUser: User = authed ?? {
      id: "guest",
      email: "guest@twiggy.in",
      name: "Guest",
      passwordHash: "",
      diet: "veg",
      allergens: [],
      city: center.city,
      address: center.defaultAddress,
      lat: center.lat,
      lng: center.lng,
      budget: 500,
      createdAt: new Date().toISOString(),
    };

    const menu = await getMenu(effectiveUser, {
      restaurant_id: id,
      safe_only: sp.get("safe_only") === "true",
      max_price: sp.get("max_price") ? Number(sp.get("max_price")) : undefined,
      max_eta: sp.get("max_eta") ? Number(sp.get("max_eta")) : undefined,
      query: sp.get("q") ?? undefined,
    });

    return NextResponse.json(menu);
  } catch (err) {
    if (err instanceof CommerceError) {
      return NextResponse.json(
        { error: err.code, message: err.message, ...(err.details ?? {}) },
        { status: err.code === "RESTAURANT_NOT_FOUND" ? 404 : 400 }
      );
    }
    return NextResponse.json(
      { error: "MENU_ERROR", message: err instanceof Error ? err.message : String(err) },
      { status: 500 }
    );
  }
}
