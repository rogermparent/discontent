import { getContentDirectory } from "@discontent/cms/fs/getContentDirectory";
import { resolveWithin } from "@discontent/cms/fs/resolveWithin";
import { readFile } from "fs/promises";
import { resolve } from "path";

export const dynamic = "force-dynamic";

/**
 * A fixture page that answers only when the test says so (67r): an import
 * held in flight while another lands, to see the one that landed reach the
 * cached pages before the other ends.
 *
 * - `?hold` — from now on, `?page` waits;
 * - `?page=<file>` — the content directory's `uploads/<file>`, once released
 *   (or after 60 s, so a test that forgets never wedges the server);
 * - `?release` — answer every waiting page, and stop holding.
 *
 * TEST_MODE only, like its siblings; the importer reaches it because the
 * fetch guard lets this server's own host through under TEST_MODE.
 */
interface HeldPageGlobal {
  __discontentHeldPage?: { released: Promise<void>; release: () => void };
}

const MAX_HOLD_MS = 60_000;

export async function GET(request: Request) {
  if (!process.env.TEST_MODE) {
    return Response.json({ error: "Not available" }, { status: 404 });
  }
  const g = globalThis as HeldPageGlobal;
  const params = new URL(request.url).searchParams;
  if (params.has("hold")) {
    g.__discontentHeldPage?.release();
    let release = () => {};
    const released = new Promise<void>((done) => {
      release = done;
    });
    g.__discontentHeldPage = { released, release };
    return Response.json({ holding: true });
  }
  if (params.has("release")) {
    g.__discontentHeldPage?.release();
    g.__discontentHeldPage = undefined;
    return Response.json({ holding: false });
  }
  const page = params.get("page");
  if (!page) return Response.json({ error: "No page" }, { status: 400 });
  let path: string;
  try {
    path = resolveWithin(
      resolve(getContentDirectory(), "uploads"),
      page,
      "upload path",
    );
  } catch {
    return Response.json({ error: "Not found" }, { status: 404 });
  }
  const held = g.__discontentHeldPage;
  if (held) {
    await Promise.race([
      held.released,
      new Promise((done) => setTimeout(done, MAX_HOLD_MS)),
    ]);
  }
  try {
    return new Response(await readFile(path, "utf8"), {
      headers: { "content-type": "text/html; charset=utf-8" },
    });
  } catch {
    return Response.json({ error: "Not found" }, { status: 404 });
  }
}
