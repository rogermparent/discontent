/**
 * A server that is stopping lets go of the connections nobody is using.
 *
 * Next answers SIGTERM with `server.close()`: no new connections, then it
 * waits for the ones it has. Node closes those idle at that instant; one that
 * was in the middle of a request is kept for the page's next one, and a page
 * that asks every few seconds (`/jobs`, a proxy in front) never lets it go
 * idle for long enough. The editor then refuses every new page until systemd
 * or docker kills it, up to 20 s of an update that needs two. So once the
 * signal has come, idle connections are closed as they appear. A request
 * under way still gets its answer.
 */
import { subscribe, unsubscribe } from "node:diagnostics_channel";
import type { Server } from "node:http";

const REQUEST_START = "http.server.request.start";
const EVERY_MS = 50;

const g = globalThis as { __recipeEditorQuickStop?: boolean };

export function letGoWhenStopping(): void {
  if (g.__recipeEditorQuickStop) return;
  g.__recipeEditorQuickStop = true;

  /* Next keeps its server to itself; Node says which one a request is on. */
  let server: Server | undefined;
  const heard = (message: unknown) => {
    server = (message as { server: Server }).server;
    unsubscribe(REQUEST_START, heard);
  };
  subscribe(REQUEST_START, heard);

  const letGo = () => {
    setInterval(() => server?.closeIdleConnections(), EVERY_MS).unref();
  };
  for (const signal of ["SIGTERM", "SIGINT"] as const) {
    /* Alone, a listener would keep the signal from stopping anything. */
    if (process.listenerCount(signal) > 0) process.once(signal, letGo);
  }
}
