import { type FileHandle, open } from "node:fs/promises";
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
 * The bytes a `Range` header asks for, both ends included: `null` when none
 * of the file is in it, and `undefined` when the whole file is the answer (no
 * header, several ranges at once, or one that can't be read).
 */
function askedRange(
  header: string | null,
  size: number,
): { start: number; end: number } | null | undefined {
  const match = /^bytes=(\d*)-(\d*)$/i.exec(header?.trim() ?? "");
  if (!match || (!match[1] && !match[2])) return undefined;
  const [first, last] = [match[1], match[2]];
  /* "bytes=-500" is the last 500. */
  if (!first) {
    const length = Math.min(Number(last), size);
    return length > 0 ? { start: size - length, end: size - 1 } : null;
  }
  const start = Number(first);
  if (last && Number(last) < start) return undefined;
  if (start >= size) return null;
  return { start, end: last ? Math.min(Number(last), size - 1) : size - 1 };
}

/** How much is read, and waits to be sent, at a time. */
const CHUNK = 64 * 1024;

/**
 * The file's bytes from `start` to `end`, both included. Closes the handle at
 * the end, or when the reader leaves.
 *
 * Not `ReadStream.toWeb`: on Node 22 a reader that leaves during a read makes
 * that throw where nothing can catch it, and a video player leaves at every
 * skip.
 */
function bytesOf(
  handle: FileHandle,
  start: number,
  end: number,
): ReadableStream<Uint8Array> {
  let at = start;
  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      try {
        if (at <= end) {
          const chunk = new Uint8Array(Math.min(CHUNK, end - at + 1));
          const { bytesRead } = await handle.read(chunk, 0, chunk.length, at);
          if (!bytesRead) throw new Error("The file was cut short");
          at += bytesRead;
          controller.enqueue(chunk.subarray(0, bytesRead));
        }
        if (at > end) {
          await handle.close();
          controller.close();
        }
      } catch (error) {
        await handle.close();
        throw error;
      }
    },
    cancel: () => handle.close(),
  });
}

/**
 * A file the browser keeps but checks before each use: the check is answered
 * "not changed" (304), with no body, while it still has the same size and
 * modification time. A transformed photo's name says its width and not its
 * content, so it can't be kept unasked: a replaced photo has the same name.
 *
 * A request for part of it (`Range`) gets that part (206). A video player
 * skips by asking for the part it needs, and Safari may play nothing from a
 * server that can't answer that. A part of a copy that has since changed
 * (`If-Range`) is the whole new file.
 *
 * `fileHeaders` are the file's own (`uploadHeaders`): its type, and how it may
 * be opened. Without them the type is a transformed photo's.
 *
 * Throws as `open` does (`ENOENT`), and for a folder too, so a route answers
 * both as missing.
 */
export async function keptFileResponse(
  request: Request,
  path: string,
  fileHeaders?: HeadersInit,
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
    const modified = stats.mtime.toUTCString();
    const headers = new Headers({
      "Accept-Ranges": "bytes",
      "Cache-Control": "no-cache",
      ETag: tag,
      "Last-Modified": modified,
    });
    if (names(request.headers.get("if-none-match"), tag)) {
      await handle.close();
      return new Response(null, { status: 304, headers });
    }
    const type = TYPES[extname(path).toLowerCase()];
    if (type) headers.set("Content-Type", type);
    headers.set("X-Content-Type-Options", "nosniff");
    new Headers(fileHeaders).forEach((value, name) => headers.set(name, value));

    const sameCopy = [null, tag, modified].includes(
      request.headers.get("if-range"),
    );
    const range =
      request.method === "GET" && sameCopy
        ? askedRange(request.headers.get("range"), stats.size)
        : undefined;
    if (range === null) {
      await handle.close();
      headers.set("Content-Range", `bytes */${stats.size}`);
      return new Response(null, { status: 416, headers });
    }
    const { start, end } = range ?? { start: 0, end: stats.size - 1 };
    if (range) {
      headers.set("Content-Range", `bytes ${start}-${end}/${stats.size}`);
    }
    headers.set("Content-Length", String(end - start + 1));
    if (request.method === "HEAD") {
      await handle.close();
      return new Response(null, { headers });
    }
    return new Response(bytesOf(handle, start, end), {
      status: range ? 206 : 200,
      headers,
    });
  } catch (error) {
    await handle.close();
    throw error;
  }
}
