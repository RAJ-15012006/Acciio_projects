import { NextRequest } from "next/server";
import { getGroupOrderDetails } from "@/lib/commerce";

export const dynamic = "force-dynamic";

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ code: string }> }
) {
  const { code } = await context.params;
  const encoder = new TextEncoder();

  const stream = new ReadableStream({
    async start(controller) {
      let closed = false;
      req.signal.addEventListener("abort", () => {
        closed = true;
      });

      let lastHash = "";
      const send = (event: string, data: unknown) => {
        if (closed) return;
        controller.enqueue(encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`));
      };

      try {
        for (let tick = 0; tick < 40 && !closed; tick++) {
          const details = await getGroupOrderDetails(code);
          const nextHash = JSON.stringify({
            items: details.items,
            status: details.status,
            total: details.total,
          });
          if (nextHash !== lastHash) {
            lastHash = nextHash;
            send("group_update", details);
          }
          await new Promise((r) => setTimeout(r, 2000));
        }
      } catch (err) {
        send("error", { message: err instanceof Error ? err.message : "Group stream error" });
      } finally {
        if (!closed) controller.close();
      }
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
    },
  });
}
