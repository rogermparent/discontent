"use client";

/** Asking the service worker (`public/sw.js`), which answers on a port. */

/** Whether this page has a worker to ask at all: production, and a browser with one. */
export function hasWorker(): boolean {
  return process.env.NODE_ENV === "production" && "serviceWorker" in navigator;
}

/**
 * The worker's answer, or undefined: no worker, an older one that doesn't know
 * the question, or none within `ms`. Waits for a first install.
 */
export async function askWorker<T>(
  message: Record<string, unknown>,
  ms: number,
): Promise<T | undefined> {
  if (!hasWorker()) return undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<undefined>((resolve) => {
    timer = setTimeout(() => resolve(undefined), ms);
  });
  const answer = (async () => {
    const container = navigator.serviceWorker;
    const worker = container.controller ?? (await container.ready).active;
    if (!worker) return undefined;
    const channel = new MessageChannel();
    const reply = new Promise<T>((resolve) => {
      channel.port1.onmessage = (event) => resolve(event.data as T);
    });
    worker.postMessage(message, [channel.port2]);
    return reply;
  })().catch(() => undefined);
  try {
    return await Promise.race([answer, late]);
  } finally {
    clearTimeout(timer);
  }
}

/** The reader asked their browser to use less data. */
export function savesData(): boolean {
  const { connection } = navigator as Navigator & {
    connection?: { saveData?: boolean };
  };
  return connection?.saveData === true;
}
