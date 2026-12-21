import { NextRequest, NextResponse } from "next/server";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { createTwiggyMcpServer } from "@/lib/mcp-server";
import { authenticateRequest } from "@/lib/request-auth";

export const dynamic = "force-dynamic";

function corsHeaders(): Record<string, string> {
  return {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
    "Access-Control-Allow-Headers":
      "Content-Type, Authorization, Mcp-Session-Id, Last-Event-ID, mcp-protocol-version",
  };
}

function withCors(res: Response): Response {
  const headers = new Headers(res.headers);
  for (const [k, v] of Object.entries(corsHeaders())) {
    headers.set(k, v);
  }
  return new Response(res.body, {
    status: res.status,
    statusText: res.statusText,
    headers,
  });
}

export async function POST(req: NextRequest) {
  const user = await authenticateRequest(req);
  if (!user) {
    return NextResponse.json(
      {
        jsonrpc: "2.0",
        error: {
          code: -32001,
          message:
            "Unauthorized: missing or invalid Bearer token. Obtain a token via POST /api/eval/token or POST /api/auth/login.",
        },
        id: null,
      },
      { status: 401, headers: corsHeaders() }
    );
  }

  // Ensure Accept header satisfies StreamableHTTP validation even for simple JSON clients
  const accept = req.headers.get("accept") || "";
  const normalizedHeaders = new Headers(req.headers);
  if (!accept.includes("application/json") || !accept.includes("text/event-stream")) {
    normalizedHeaders.set("accept", "application/json, text/event-stream");
  }

  const normalizedRequest = new Request(req.url, {
    method: req.method,
    headers: normalizedHeaders,
    body: await req.text(),
  });

  const transport = new WebStandardStreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true,
  });

  const server = createTwiggyMcpServer(user);
  await server.connect(transport);

  try {
    const response = await transport.handleRequest(normalizedRequest);
    return withCors(response);
  } finally {
    await server.close().catch(() => undefined);
  }
}

export async function GET(req: NextRequest) {
  const user = await authenticateRequest(req);
  if (!user) {
    return NextResponse.json(
      { error: "Unauthorized" },
      { status: 401, headers: corsHeaders() }
    );
  }
  // Stateless Streamable HTTP server: standalone GET SSE stream is not required
  return NextResponse.json(
    {
      jsonrpc: "2.0",
      error: { code: -32000, message: "Method not allowed: use POST /mcp for stateless Streamable HTTP." },
      id: null,
    },
    { status: 405, headers: { ...corsHeaders(), Allow: "POST, DELETE, OPTIONS" } }
  );
}

export async function DELETE(req: NextRequest) {
  const user = await authenticateRequest(req);
  if (!user) {
    return NextResponse.json(
      { error: "Unauthorized" },
      { status: 401, headers: corsHeaders() }
    );
  }
  return new NextResponse(null, { status: 204, headers: corsHeaders() });
}

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: corsHeaders() });
}
