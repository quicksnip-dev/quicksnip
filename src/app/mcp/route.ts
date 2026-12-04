// Remote MCP server: `claude mcp add --transport http quicksnip https://www.quicksnip.app/mcp`
// Stateless Streamable HTTP. Every POST is answered with JSON; there is no SSE stream or session.
import { handleMessage, type JsonRpcResponse } from "@/lib/mcp";
import { getSnippet, getSnippetIndex } from "@/lib/snippets";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const store = { index: getSnippetIndex, get: getSnippet };

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, GET, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Accept, Authorization, Mcp-Session-Id, Mcp-Protocol-Version, Last-Event-ID",
  "Access-Control-Expose-Headers": "Mcp-Session-Id",
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });

export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return json({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } }, 400);
  }

  const messages = Array.isArray(body) ? body : [body];
  const responses = messages.map((m) => handleMessage(store, m)).filter((r): r is JsonRpcResponse => r !== null);

  // Only notifications or client responses: acknowledge without a body.
  if (!responses.length) return new Response(null, { status: 202, headers: CORS });
  return json(Array.isArray(body) ? responses : responses[0]);
}

/** This server never pushes messages, so it does not open an SSE stream. */
export function GET() {
  return new Response(
    "QuickSnip MCP server. Connect an MCP client to this URL, e.g.\n" +
      "claude mcp add --transport http quicksnip https://www.quicksnip.app/mcp\n",
    { status: 405, headers: { ...CORS, Allow: "POST", "Content-Type": "text/plain; charset=utf-8" } },
  );
}

/** Sessions are not used, so there is nothing to end. */
export function DELETE() {
  return new Response(null, { status: 405, headers: { ...CORS, Allow: "POST" } });
}

export function OPTIONS() {
  return new Response(null, { status: 204, headers: CORS });
}
