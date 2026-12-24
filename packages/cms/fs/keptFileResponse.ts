import { ReadStream } from "node:fs";
import { open } from "node:fs/promises";
import { extname } from "node:path";

const TYPES: Record<string, string> = {
  ".webp": "image/webp",
  ".jpg": "image/jpeg",
};

/** Whether `If-None-Match` names this copy, or any (`*`). */
function names(header: string | null, tag: string): boolean {
  return (header ?? "")
    .split(",")
    .map((part) => part.trim().replace(/^W\//, ""))
    .some((part) => part === tag || part === "*");
}

/**
 * A file the browser keeps but checks before each use: the check is answered
 * "not changed" (304), with no body, while it still has the same size and
 * modification time. A transformed photo's name says its width and not its
 * content, so it can't be kept unasked: a replaced photo has the same name.
 *
 * Throws as `open` does (`ENOENT`), and for a folder too, so a route answers
 * both as missing.
 */
export async function keptFileResponse(
  request: Request,
  path: string,
): Promise<Response> {
  const handle = await open(path);
  try {
    const stats = await handle.stat();
    if (!stats.isFile()) {
      throw Object.assign(new Error(`${path} is not a file`), {
        code: "ENOENT",
      });
    }
    const tag = `"${stats.size.toString(36)}-${Math.round(stats.mtimeMs).toString(36)}"`;
    const headers = new Headers({
      "Cache-Control": "no-cache",
      ETag: tag,
      "Last-Modified": stats.mtime.toUTCString(),
    });
    if (names(request.headers.get("if-none-match"), tag)) {
      await handle.close();
      return new Response(null, { status: 304, headers });
    }
    const type = TYPES[extname(path).toLowerCase()];
    if (type) headers.set("Content-Type", type);
    headers.set("Content-Length", String(stats.size));
    headers.set("X-Content-Type-Options", "nosniff");
    /* The stream closes the handle, at its end or when the reader leaves. */
    const body = ReadStream.toWeb(handle.createReadStream()) as ReadableStream;
    return new Response(body, { headers });
  } catch (error) {
    await handle.close();
    throw error;
  }
}
