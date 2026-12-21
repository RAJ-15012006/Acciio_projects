import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { addGroupOrderItem, CommerceError } from "@/lib/commerce";

export const dynamic = "force-dynamic";

const AddGroupItemSchema = z.object({
  dish_id: z.string().min(1),
  quantity: z.number().int().min(1).max(20).optional().default(1),
  added_by: z.string().min(1).max(40),
});

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ code: string }> }
) {
  try {
    const { code } = await context.params;
    const body = await req.json().catch(() => null);
    const parsed = AddGroupItemSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "INVALID_INPUT", details: parsed.error.flatten() },
        { status: 400 }
      );
    }
    const updated = await addGroupOrderItem(code, parsed.data);
    return NextResponse.json(updated);
  } catch (err) {
    if (err instanceof CommerceError) {
      return NextResponse.json({ error: err.code, message: err.message }, { status: 400 });
    }
    return NextResponse.json(
      { error: "GROUP_ADD_ERROR", message: err instanceof Error ? err.message : String(err) },
      { status: 500 }
    );
  }
}
