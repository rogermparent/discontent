import { closeCachedEnvironments } from "@discontent/cms/lmdb/environmentCache";
import type { McpServer } from "@modelcontextprotocol/server";
import { serveStdio } from "@modelcontextprotocol/server/stdio";
import { toErrorObject } from "./errors";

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
