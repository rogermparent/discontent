/*
 * The todo app's service worker. It keeps one page, `/kept`, which has every
 * list and its whole history in it and draws whichever one the address asks
 * for, with the files that page needs. It answers with it only when the app
 * itself doesn't answer: a page the app can draw is never an old one.
 *
 * What is changed meanwhile waits in the page's own storage
 * (`todo-collection/components/waiting.ts`), not here. The timers' alerts are
 * `sw-timers.js`, and what is due is `sw-due.js`.
 */
importScripts("/sw-timers.js", "/sw-due.js");

const PAGE = "todo-page";
const FILES = "todo-files";
/** Silence for this long is no answer: a phone that has left the house. */
const SLOW_MS = 4000;

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) =>
  event.waitUntil(self.clients.claim()),
);

let keeping = Promise.resolve();
self.addEventListener("message", (event) => {
  if (event.data !== "keep") return;
  keeping = keeping.then(keep).catch(() => {});
  event.waitUntil(keeping);
});

/** The files first and the page last, so a page that is kept can be drawn. */
async function keep() {
  const response = await fetch("/kept", { cache: "no-store" });
  /* Signed out, it is the sign-in page: that is not to be kept. */
  if (!response.ok || response.redirected) return;
  const html = await response.clone().text();
  const files = await caches.open(FILES);
  const wanted = new Set(named(html));
  for (const path of wanted) {
    let file = await files.match(path);
    if (!file) {
      file = await fetch(path);
      if (!file.ok) return;
      await files.put(path, file.clone());
    }
    /* The stylesheet names the fonts. */
    if (path.endsWith(".css")) {
      for (const one of named(await file.text())) wanted.add(one);
    }
  }
  await (await caches.open(PAGE)).put("/kept", response);
  for (const { url } of await files.keys()) {
    if (!wanted.has(new URL(url).pathname)) await files.delete(url);
  }
}

/** Every built file a page or a stylesheet names, as an address here. */
function named(text) {
  return [
    ...text.matchAll(/(?:\/_next\/|\.\.\/)?static\/[\w./~%()[\]-]+\.\w+/g),
  ].map(([path]) => `/_next/${path.slice(path.indexOf("static/"))}`);
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== self.location.origin) return;
  if (url.pathname.startsWith("/_next/static/")) {
    event.respondWith(fileOf(request, url));
  } else if (
    request.mode === "navigate" &&
    /^\/(agenda|(list|together)\/[^/]+)?$/.test(url.pathname)
  ) {
    event.respondWith(pageOf(request));
  }
});

async function fileOf(request, { pathname }) {
  const files = await caches.open(FILES);
  return (await files.match(pathname)) ?? fetch(request);
}

async function pageOf(request) {
  const answer = fetch(request).then((response) => {
    /* What stands in front of the app says these while the app is down. */
    if ([502, 503, 504].includes(response.status)) throw new Error("down");
    return response;
  });
  try {
    return await Promise.race([
      answer,
      new Promise((_, reject) => setTimeout(reject, SLOW_MS)),
    ]);
  } catch {
    const kept = await (await caches.open(PAGE)).match("/kept");
    return kept ?? answer;
  }
}
