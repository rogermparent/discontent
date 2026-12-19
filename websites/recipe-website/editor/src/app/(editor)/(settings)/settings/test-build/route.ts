import { latestBuild, setLatestBuildOverride } from "@/pwa/latestBuild";

/**
 * Test-only: `GET /settings/test-build?build=test-b` makes `/api/version`
 * answer that build, as if a new one had been deployed, until a call
 * without `build` puts this server's own back (`pwa-offline.spec`, in
 * `afterEach`). Each Playwright worker has its own server, so no other spec
 * sees it. 404 outside TEST_MODE.
 */
export async function GET(request: Request) {
  if (!process.env.TEST_MODE) {
    return Response.json({ error: "Not available" }, { status: 404 });
  }
  const build = new URL(request.url).searchParams.get("build");
  setLatestBuildOverride(build || undefined);
  return Response.json({ build: latestBuild() }, { status: 200 });
}
