/**
 * `pnpm --filter resume-builder mcp`: the resume tools as an MCP server over
 * standard input and output, for a client on this machine. It opens no port.
 *
 * stdout is the protocol's: anything else printed there breaks the client, so
 * what this says goes to stderr and `.mcp.json` runs it with `pnpm --silent`.
 */
import { closeCachedEnvironments } from "@discontent/cms/lmdb/environmentCache";
import { serveStdio } from "@modelcontextprotocol/server/stdio";
import { resolveTarget } from "../cli/target";
import { toErrorObject } from "../controller/curation/errors";
import { createResumeServer } from "./registry";

function main() {
  const ctx = resolveTarget();
  console.error(`resumes MCP: ${ctx.contentDirectory}`);

  const handle = serveStdio(() => createResumeServer(ctx), {
    onerror: (error) => console.error(`resumes MCP: ${error.message}`),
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
      console.error(`resumes MCP: ${String(error)}`);
    }
    process.exit(0);
  };
  process.on("SIGINT", close);
  process.on("SIGTERM", close);
  process.stdin.on("end", close);
  process.stdin.on("close", close);
}

try {
  main();
} catch (error) {
  console.error(`resumes MCP: ${toErrorObject(error).error.message}`);
  process.exit(1);
}
