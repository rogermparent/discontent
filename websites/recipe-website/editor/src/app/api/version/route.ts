import { BUILD_STAMP } from "@/pwa/build";

/**
 * `GET /api/version` → `{build}`: the build this server runs (64b). Signed
 * out, never cached — an open app asks it to see that a new build is up.
 */
export const dynamic = "force-dynamic";

export function GET() {
  return Response.json(
    { build: BUILD_STAMP },
    { headers: { "cache-control": "no-store" } },
  );
}
