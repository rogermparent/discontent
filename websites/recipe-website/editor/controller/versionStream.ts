/**
 * Server-sent events that say which version of a thing the editor has, and
 * nothing of what is in it: the shopping list (`docs/shopping-live.md`), and
 * what is cooking on another screen (`docs/cook-another-screen.md`).
 */
import {
  SHOPPING_EVENT,
  SHOPPING_PING_EVENT,
  SHOPPING_PING_MS,
} from "recipe-website-common/util/shoppingLive";

/**
 * A stream ends after this long and the page opens another, so nobody
 * signed out meanwhile goes on hearing that something changed.
 */
export const STREAM_MAX_MS = 10 * 60_000;

/** Every open stream's end, for a server that is stopping. */
const STREAMS = Symbol.for("recipe-editor/versionStreams");

/**
 * Next answers SIGTERM by waiting for the requests it has, and these end
 * only when the page goes: an update of the editor would wait until it was
 * killed. Next's own handler still ends the process.
 */
function openStreams(): Set<() => void> {
  const holder = globalThis as { [STREAMS]?: Set<() => void> };
  if (!holder[STREAMS]) {
    const open = (holder[STREAMS] = new Set<() => void>());
    const endAll = () => {
      for (const end of [...open]) end();
    };
    for (const signal of ["SIGTERM", "SIGINT"] as const) {
      /* Alone, a listener would keep the signal from stopping anything. */
      if (process.listenerCount(signal) > 0) process.on(signal, endAll);
    }
  }
  return holder[STREAMS];
}

/**
 * A stream of versions: each one `watch` says, as `event: version`, and a ping
 * between them. `say` is for what else there is to say beside it.
 */
export async function versionStream(
  signal: AbortSignal,
  watch: (
    hear: (version: string) => void,
    say: (event: string, data: string) => void,
  ) => (() => void) | Promise<() => void>,
): Promise<Response> {
  const encoder = new TextEncoder();
  let controller!: ReadableStreamDefaultController<Uint8Array>;
  let ended = false;
  let stopWatching: (() => void) | undefined;

  const end = () => {
    if (ended) return;
    ended = true;
    stopWatching?.();
    clearInterval(ping);
    clearTimeout(limit);
    openStreams().delete(end);
    signal.removeEventListener("abort", end);
    try {
      controller.close();
    } catch {
      /* The page closed it first. */
    }
  };
  const send = (event: string, data: string) => {
    if (ended) return;
    try {
      controller.enqueue(encoder.encode(`event: ${event}\ndata: ${data}\n\n`));
    } catch {
      end();
    }
  };
  const body = new ReadableStream<Uint8Array>({
    start(given) {
      controller = given;
    },
    cancel: () => end(),
  });
  /* An event, not a comment: the page can tell a silent line from a dead one. */
  const ping = setInterval(
    () => send(SHOPPING_PING_EVENT, "1"),
    SHOPPING_PING_MS,
  );
  const limit = setTimeout(end, STREAM_MAX_MS);
  ping.unref?.();
  limit.unref?.();
  openStreams().add(end);
  signal.addEventListener("abort", end);

  try {
    stopWatching = await watch(
      (version) => send(SHOPPING_EVENT, version),
      send,
    );
  } catch (error) {
    end();
    throw error;
  }
  /* Gone while it was looked up. */
  if (ended) stopWatching();
  else if (signal.aborted) end();
  return new Response(body, {
    headers: {
      "content-type": "text/event-stream; charset=utf-8",
      /* `no-transform`: compressed, an event waits for the next to fill it. */
      "cache-control": "no-cache, no-transform",
      "x-accel-buffering": "no",
    },
  });
}
