/*
 * Run by `test/urlGuardGlobalDispatcher.test.ts` in a process of its own,
 * so nothing has loaded undici before it does. Node's own `fetch` makes its
 * global dispatcher first; then the guard loads, sends a request through a
 * pinned dispatcher and a plain `fetch`, and the script prints whether the
 * global dispatcher is still the one Node made.
 */
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";

const LEGACY = Symbol.for("undici.globalDispatcher.1");
const UNDICI_8 = Symbol.for("undici.globalDispatcher.2");

type Globals = Record<symbol, unknown>;

async function main(): Promise<void> {
  await fetch("data:,node");
  const before = (globalThis as Globals)[LEGACY];

  const { pinnedDispatcher } =
    await import("../../../packages/url-guard/pinnedDispatcher");
  await import("../../../packages/url-guard/guardedFetch");

  const server = createServer((_request, response) => response.end("ok"));
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  const { port } = server.address() as AddressInfo;
  const dispatcher = pinnedDispatcher(["127.0.0.1"]);
  const pinned = await fetch(`http://pinned.example:${port}/`, {
    dispatcher,
  } as RequestInit);
  const pinnedText = await pinned.text();
  await dispatcher.close();
  const plain = await (await fetch(`http://127.0.0.1:${port}/`)).text();
  server.close();

  const after = (globalThis as Globals)[LEGACY];
  console.log(
    JSON.stringify({
      hadNodeDispatcher: before !== undefined,
      beforeName: (before as object | undefined)?.constructor?.name,
      same: before === after,
      undici8Global: UNDICI_8 in globalThis,
      pinned: pinnedText,
      plain,
    }),
  );
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
