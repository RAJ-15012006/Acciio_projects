import { NextResponse } from "next/server";
import { catalog, db } from "@/lib/db";

export const dynamic = "force-dynamic";

export async function GET() {
  return NextResponse.json({
    ok: true,
    service: "twiggy-genie",
    storage: db.storageMode(),
    restaurants: catalog.getAllRestaurants().length,
    dishes: catalog.getAllDishes().length,
    timestamp: new Date().toISOString(),
  });
}
