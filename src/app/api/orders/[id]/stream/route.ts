import { NextRequest, NextResponse } from "next/server";
import { trackOrder } from "@/lib/commerce";
import { authenticateRequest } from "@/lib/request-auth";

export const dynamic = "force-dynamic";

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const user = await authenticateRequest(req);
  if (!user) return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });
  const { id } = await context.params;

  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      let closed = false;
      req.signal.addEventListener("abort", () => {
        closed = true;
      });

      let lastStatus = "";
      let lastTimelineLen = -1;

      const sendEvent = (event: string, data: unknown) => {
        if (closed) return;
        controller.enqueue(
          encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`)
        );
      };

      try {
        for (let tick = 0; tick < 30 && !closed; tick++) {
          const order = await trackOrder(user, id);
          if (order.status !== lastStatus || order.timeline.length !== lastTimelineLen) {
            lastStatus = order.status;
            lastTimelineLen = order.timeline.length;
            sendEvent("order_status", order);
          }
          if (order.status === "DELIVERED" || order.status === "CANCELLED") {
            sendEvent("done", { status: order.status });
            break;
          }
          await new Promise((r) => setTimeout(r, 2500));
        }
      } catch (err) {
        sendEvent("error", {
          message: err instanceof Error ? err.message : "Order tracking stream error",
        });
      } finally {
        if (!closed) {
          controller.close();
        }
      }
    },
  });

  return new NextResponse(stream, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
    },
  });
}
