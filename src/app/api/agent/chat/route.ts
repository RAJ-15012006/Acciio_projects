import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { ChatTurnMessage, runGenieAgent } from "@/lib/agent";
import { authenticateRequest } from "@/lib/request-auth";

export const dynamic = "force-dynamic";

const ChatRequestSchema = z.object({
  message: z.string().min(1).max(1500),
  history: z
    .array(
      z.object({
        role: z.enum(["user", "assistant"]),
        content: z.string(),
      })
    )
    .optional()
    .default([]),
  stream: z.boolean().optional().default(true),
  language: z.enum(["en", "hi", "ta", "kn"]).optional().default("en"),
});

export async function POST(req: NextRequest) {
  const user = await authenticateRequest(req);
  if (!user) {
    return NextResponse.json(
      { error: "UNAUTHORIZED", message: "Please sign in or pass a Bearer token." },
      { status: 401 }
    );
  }

  const body = await req.json().catch(() => null);
  const parsed = ChatRequestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "INVALID_CHAT_REQUEST", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const { message, history, stream, language } = parsed.data;

  if (!stream) {
    const result = await runGenieAgent(user, message, history as ChatTurnMessage[], undefined, language);
    return NextResponse.json(result);
  }

  const encoder = new TextEncoder();
  const sseStream = new ReadableStream({
    async start(controller) {
      const send = (event: string, data: unknown) => {
        controller.enqueue(
          encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`)
        );
      };

      try {
        const result = await runGenieAgent(
          user,
          message,
          history as ChatTurnMessage[],
          {
            onToolTrace(trace) {
              send("tool_trace", trace);
            },
            onToken(chunk) {
              send("token", { text: chunk });
            },
            onPreview(preview) {
              send("preview", preview);
            },
            onOrderPlaced(order) {
              send("order_placed", order);
            },
            onCartUpdated(cart) {
              send("cart", cart);
            },
          },
          language
        );
        send("done", result);
      } catch (err) {
        send("error", {
          message: err instanceof Error ? err.message : "Agent execution error",
        });
      } finally {
        controller.close();
      }
    },
  });

  return new NextResponse(sseStream, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
    },
  });
}
