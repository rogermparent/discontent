import { latestBuild } from "@/pwa/latestBuild";

/**
 * `GET /api/version` → `{build}`: the build this editor runs (64b). An open
 * app asks it when it comes back into view, when the device comes back
 * online and every half hour (`pwa/ServiceWorker.tsx`): another stamp than
 * the page's means a new build is up, and its worker is registered so "New
 * version — Reload" can offer it. Signed out (it says nothing but which
 * build), never cached — by the HTTP cache or by the worker, which leaves
 * every `/api/*` route to the network.
 */
export const dynamic = "force-dynamic";

export function GET() {
  return Response.json(
    { build: latestBuild() },
    { headers: { "cache-control": "no-store" } },
  );
}
