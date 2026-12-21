import { NextRequest, NextResponse } from "next/server";
import { searchRestaurants } from "@/lib/commerce";
import { getCityCenter } from "@/lib/geo";
import { authenticateRequest } from "@/lib/request-auth";
import { User } from "@/lib/types";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const authed = await authenticateRequest(req);
  const sp = req.nextUrl.searchParams;
  const fallbackCity = sp.get("city") || "Bengaluru";
  const center = getCityCenter(fallbackCity);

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

  const result = await searchRestaurants(effectiveUser, {
    city: sp.get("city") ?? undefined,
    cuisine: sp.get("cuisine") ?? undefined,
    query: sp.get("q") ?? sp.get("query") ?? undefined,
    max_price: sp.get("max_price") ? Number(sp.get("max_price")) : undefined,
    min_rating: sp.get("min_rating") ? Number(sp.get("min_rating")) : undefined,
    max_eta: sp.get("max_eta") ? Number(sp.get("max_eta")) : undefined,
    spice_level: sp.get("spice_level") ? Number(sp.get("spice_level")) : undefined,
    open_only: sp.get("open_only") === "true",
    limit: sp.get("limit") ? Number(sp.get("limit")) : 24,
  });

  return NextResponse.json(result);
}
