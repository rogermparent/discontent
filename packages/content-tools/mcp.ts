/**
 * Tools as data, and the MCP server that serves them.
 *
 * Success is the tool's own result, as structured content and as its JSON;
 * failure is `{error: {code, message, …}}` the same way with `isError`. Input
 * the schema refuses is answered by the SDK before it gets here.
 */
import {
  McpServer,
  type CallToolResult,
  type ToolAnnotations,
} from "@modelcontextprotocol/server";
import { serveStdio } from "@modelcontextprotocol/server/stdio";
import { closeCachedEnvironments } from "@discontent/cms/lmdb/environmentCache";
import type { z } from "zod";
import { toErrorObject } from "./errors";

export interface Tool {
  name: string;
  title: string;
  description: string;
  inputSchema: z.ZodObject;
  annotations: ToolAnnotations;
  run: (input: never) => Promise<object>;
}

/** Keeps each tool's `run` typed by its own schema. */
export function tool<TShape extends z.ZodRawShape>(
  definition: Omit<Tool, "inputSchema" | "run"> & {
    inputSchema: z.ZodObject<TShape, z.core.$strict>;
    run: (
      input: z.output<z.ZodObject<TShape, z.core.$strict>>,
    ) => Promise<object>;
  },
): Tool {
  return definition as unknown as Tool;
}

export const READ: ToolAnnotations = {
  readOnlyHint: true,
  openWorldHint: false,
};
export const ADD: ToolAnnotations = {
  readOnlyHint: false,
  destructiveHint: false,
  openWorldHint: false,
};
/** Replaces what was there, so a client should treat it with care. */
export const CHANGE: ToolAnnotations = { ...ADD, destructiveHint: true };

export interface ServerInfo {
  name: string;
  version: string;
  instructions: string;
}

export function createServer(
  { name, version, instructions }: ServerInfo,
  tools: Tool[],
): McpServer {
  const server = new McpServer(
    { name, version },
    { capabilities: { tools: {} }, instructions },
  );
  for (const { name: toolName, run, ...definition } of tools) {
    server.registerTool(
      toolName,
      definition,
      async (input: unknown): Promise<CallToolResult> => {
        let result: object;
        let isError = false;
        try {
          result = await run(input as never);
        } catch (error) {
          result = toErrorObject(error);
          isError = true;
        }
        return {
          content: [{ type: "text", text: JSON.stringify(result) }],
          structuredContent: result as Record<string, unknown>,
          ...(isError ? { isError } : {}),
        };
      },
    );
  }
  return server;
}

/**
 * Serve over standard input and output, for a client on this machine. It
 * opens no port.
 *
 * stdout is the protocol's: anything else printed there breaks the client, so
 * what this says goes to stderr and `.mcp.json` runs it with `pnpm --silent`.
 */
export function serve(
  name: string,
  start: () => { banner: string; create: () => McpServer },
): void {
  const say = (message: string) => console.error(`${name} MCP: ${message}`);
  let started;
  try {
    started = start();
  } catch (error) {
    say(toErrorObject(error).error.message);
    process.exit(1);
  }
  say(started.banner);
  const handle = serveStdio(started.create, {
    onerror: (error) => say(error.message),
  });

  /* Once, however the client says goodbye: the index is a mapped file, and
   * closing it twice or not at all trips the next process that opens it. */
  let closing = false;
  const close = async () => {
    if (closing) return;
    closing = true;
    try {
      await handle.close();
      await closeCachedEnvironments();
    } catch (error) {
      say(String(error));
    }
    process.exit(0);
  };
  process.on("SIGINT", close);
  process.on("SIGTERM", close);
  process.stdin.on("end", close);
  process.stdin.on("close", close);
}
