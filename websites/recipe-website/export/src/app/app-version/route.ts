import { BUILD_STAMP } from "../../pwa/build";

/*
 * 66d: the build this site is, as JSON — `out/app-version`, a static file.
 * An open app asks for it when it comes back into view and every half hour
 * (`pwa/ServiceWorker.tsx`): a different stamp means a newer build is
 * deployed, and its worker is registered so "Update ready" can offer it.
 * Never cached by the worker. (Not `/build`: ESLint ignores a path segment
 * of that name — 64b's trap.)
 */
export const dynamic = "force-static";

export function GET() {
  return Response.json({ build: BUILD_STAMP });
}
