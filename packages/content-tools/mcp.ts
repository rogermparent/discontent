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
