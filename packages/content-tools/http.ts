/**
 * Tools over HTTP: one authenticated request in, one answer out.
 *
 * A bearer token is the only way in. A browser never sends one by itself, so
 * no other site a person has open can reach a tool through them, which a
 * session cookie would allow. Every request is checked, listing the tools
 * included, and before its body is read.
 */
import { createMcpHandler } from "@modelcontextprotocol/server";
import { createServer, type ServerInfo, type Tool } from "./mcp";

export interface Caller {
  scope: "read" | "write";
}

const BEARER = /^Bearer\s+(\S+)\s*$/i;

function refuse(): Response {
  return Response.json(
    {
      error: {
        code: "unauthenticated",
        message: "Send an API token: Authorization: Bearer <token>.",
      },
    },
    {
      status: 401,
      headers: { "WWW-Authenticate": "Bearer", "Cache-Control": "no-store" },
    },
  );
}

export async function handleTools<T extends Caller>(
  request: Request,
  {
    identify,
    tools,
    info,
  }: {
    /** Who a token belongs to, or `null` for one that isn't good. */
    identify: (token: string) => Promise<T | null>;
    tools: (caller: T) => Tool[];
    info: ServerInfo;
  },
): Promise<Response> {
  const token = BEARER.exec(request.headers.get("authorization") ?? "")?.[1];
  const caller = token ? await identify(token) : null;
  if (!caller) return refuse();

  /* A read token's session has no writes to call, rather than ones that
   * fail. Anything not marked as a read counts as a write. */
  const offered = tools(caller).filter(
    ({ annotations }) =>
      caller.scope === "write" || annotations.readOnlyHint === true,
  );
  const handler = createMcpHandler(() => createServer(info, offered), {
    /* Each answer is one frame and then the end, so there is nothing to
     * keep alive. */
    keepAliveMs: 0,
    onerror: (error) => console.error(`${info.name} MCP: ${error.message}`),
  });
  const response = await handler.fetch(request);
  const headers = new Headers(response.headers);
  headers.set("Cache-Control", "no-store");
  return new Response(response.body, { status: response.status, headers });
}
