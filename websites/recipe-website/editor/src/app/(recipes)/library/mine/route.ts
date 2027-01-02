import { createHash } from "node:crypto";
import { notFound } from "next/navigation";
import { getContentDirectory } from "@discontent/cms/fs/getContentDirectory";
import { readMine } from "recipe-editor/controller/readMine";
import { auth } from "@/auth";

export const dynamic = "force-dynamic";

/**
 * What only the owner sees, as one document for their own installed app to
 * keep (`public/sw-away.js`). Anyone else gets the answer an address that
 * isn't there gets. `x-mine-have` is the version the app has: still the same
 * is a 204, with nothing to send.
 *
 * `no-store`: no cache but the app's own, which a sign-out empties, keeps it.
 */
export async function GET(request: Request) {
  if (!(await auth())?.user?.email) notFound();
  const body = JSON.stringify(
    await readMine({ contentDirectory: getContentDirectory() }),
  );
  const version = createHash("sha256")
    .update(body)
    .digest("base64url")
    .slice(0, 22);
  const headers = {
    "cache-control": "private, no-store",
    "x-mine-version": version,
  };
  return request.headers.get("x-mine-have") === version
    ? new Response(null, { status: 204, headers })
    : new Response(body, {
        headers: { ...headers, "content-type": "application/json" },
      });
}
