// @vitest-environment node
//
// `controller/instance/quickStop.ts`: a stopping server closes the connections
// a page keeps open between its requests, and still answers the request it has.
// In a process of its own: the module listens for this process's SIGTERM.

import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import { expect, it } from "vitest";

const MODULE = resolve(
  __dirname,
  "../websites/recipe-website/editor/controller/instance/quickStop.ts",
);

/*
 * A server that stops as Next does (`close()` on SIGTERM, exit once closed),
 * and a page that asks it again every 100 ms on one kept connection. The
 * signal comes while a request is under way, so `close()` itself leaves that
 * connection open.
 */
const PROGRAM = `
import http from "node:http";
import { letGoWhenStopping } from ${JSON.stringify(MODULE)};
let sent = false;
const server = http.createServer((request, response) => {
  if (!sent && request.url === "/slow") {
    sent = true;
    process.kill(process.pid, "SIGTERM");
  }
  setTimeout(() => response.end("ok"), 200);
});
process.on("SIGTERM", () =>
  server.close(() => { console.log("closed"); setTimeout(process.exit, 200, 0); }));
if (process.env.LET_GO) letGoWhenStopping();
server.listen(0, () => {
  const agent = new http.Agent({ keepAlive: true, maxSockets: 1 });
  const { port } = server.address();
  const ask = (path) => http.get({ port, path, agent }, (response) => {
    response.resume();
    response.on("end", () => {
      console.log("answered " + path);
      setTimeout(ask, 100, path === "/first" ? "/slow" : "/again");
    });
  }).on("error", () => {});
  ask("/first");
});
setTimeout(() => { console.log("still open"); process.exit(0); }, 2500);
`;

function stopWhileAsking(env: Record<string, string>) {
  const { stdout } = spawnSync(
    process.execPath,
    ["--experimental-strip-types", "--input-type=module", "-e", PROGRAM],
    { encoding: "utf8", env: { ...process.env, ...env } },
  );
  return stdout.trim().split("\n");
}

it("closes a page's kept connection once its request is answered", () => {
  /* Sorted: the page hears its answer as the server hears it was the last. */
  expect(stopWhileAsking({ LET_GO: "1" }).sort()).toEqual([
    "answered /first",
    "answered /slow",
    "closed",
  ]);
});

it("is what does it: Node alone keeps answering on that connection", () => {
  expect(stopWhileAsking({ LET_GO: "" }).at(-1)).toBe("still open");
});
