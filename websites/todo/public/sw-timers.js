/*
 * The timers' part of the service worker: it is what runs when the app is
 * closed. The server's push (`packages/timers/server`) starts it, and it alerts
 * by itself between two of those, which come every 30 seconds until somebody
 * hears the timer.
 *
 * "Stop", "+5 min", a swipe or a tap is one change to the timer, sent to the
 * server for every device. Where the app can't be asked, it is kept for the
 * page to send (`packages/timers/client/store.ts`).
 *
 * A timer that is still counting when the app is left gets a silent note that
 * says when it rings; a browser can't draw a countdown on a lock screen. How
 * loud an alert is, and whether it pops up, is up to the phone's own settings.
 */
(function (scope) {
  const ADDRESS = "/api/timers";
  const ANSWERS = "timer-answers";
  const MORE_MS = 5 * 60_000;
  const REACH_MS = 8_000;
  /* A push is let work for about half a minute, until the next one comes. */
  const ROUND_MS = 10_000;
  const ROUNDS = 3;

  const clock = (at) =>
    new Date(at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  const wait = (ms) => new Promise((done) => setTimeout(done, ms));
  const tagOf = ({ id }) => `timer:${id}`;
  const shown = (timer) =>
    scope.registration.getNotifications(timer && { tag: tagOf(timer) });
  const windows = () =>
    scope.clients.matchAll({ type: "window", includeUncontrolled: true });

  async function ask(changes) {
    const response = await fetch(ADDRESS, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ sentAt: Date.now(), changes }),
      signal: AbortSignal.timeout(REACH_MS),
    });
    if (!response.ok) throw new Error(String(response.status));
    return (await response.json()).timers;
  }

  /** Still ringing, as far as the server knows; yes when it doesn't answer. */
  async function stillRings({ id, at }) {
    const kept = await (await caches.open(ANSWERS)).match(`/${id}`);
    if (kept && (await kept.json()).was === at) return false;
    const timers = await ask([]).catch(() => undefined);
    if (!timers) return true;
    return timers.some((one) => one.id === id && one.at === at && !one.heard);
  }

  const alertFor = (timer) =>
    scope.registration.showNotification(`${timer.label}: time’s up`, {
      body: `Rang ${clock(timer.endsAt)}`,
      tag: tagOf(timer),
      renotify: true,
      requireInteraction: true,
      vibrate: [400, 150, 400, 150, 400],
      icon: "/icons/192.png",
      actions: [
        { action: "stop", title: "Stop" },
        { action: "more", title: "+5 min" },
      ],
      data: { timer },
    });

  const noteFor = (timer, lost) =>
    scope.registration.showNotification(
      `${timer.label} rings at ${clock(timer.endsAt)}`,
      {
        ...(lost ? { body: "Only while the app is open." } : {}),
        tag: tagOf(timer),
        silent: true,
        icon: "/icons/192.png",
        actions: [
          { action: "stop", title: "End it" },
          { action: "more", title: "+5 min" },
        ],
        data: { timer, note: true },
      },
    );

  async function ring({ timer, now }) {
    /* `endsAt` is on the server's clock. */
    const here = { ...timer, endsAt: timer.endsAt + Date.now() - now };
    const pages = await windows();
    if (pages.some((one) => one.focused && one.visibilityState === "visible")) {
      /* Somebody is looking at one, and it rings by itself. */
      pages.forEach((page) => page.postMessage({ type: "timers" }));
      return;
    }
    if (!(await stillRings(timer))) {
      /* A browser wants something shown for each push, if only for a moment. */
      await alertFor(here);
      return close(timer);
    }
    await alertFor(here);
    for (let round = 1; round < ROUNDS; round++) {
      await wait(ROUND_MS);
      if ((await shown(timer)).length === 0) return;
      if (!(await stillRings(timer))) return close(timer);
      await alertFor(here);
    }
  }

  async function close(timer) {
    for (const one of await shown(timer)) one.close();
  }

  /** What was answered on an alert, everywhere it matters. */
  async function answer(timer, action) {
    const at = Math.max(Date.now(), timer.at + 1);
    const { heard: _heard, ...rest } = timer;
    const endsAt = Math.max(Date.now(), timer.endsAt) + MORE_MS;
    const change = {
      id: timer.id,
      at,
      was: timer.at,
      timer:
        action === "more"
          ? { ...rest, at, endsAt }
          : action === "end"
            ? null
            : { ...rest, at, heard: true },
    };
    const kept = await caches.open(ANSWERS);
    /* First, so that a push on its way already finds it answered. */
    await kept.put(`/${timer.id}`, new Response(JSON.stringify(change)));
    for (const page of await windows()) {
      page.postMessage({ type: "timers", change });
    }
    const sent = await ask([change]).then(
      () => kept.delete(`/${timer.id}`),
      () => false,
    );
    if (action === "more") await noteFor(change.timer, !sent);
  }

  /** Bring the app up at one of its pages; `sw-due.js` has this too. */
  async function open({ url }) {
    const pages = await windows();
    const there = pages.find((page) => new URL(page.url).pathname === url);
    if (there) return there.focus();
    const [page] = pages;
    if (!page) return scope.clients.openWindow(url);
    await page.focus();
    return page.navigate(url).catch(() => scope.clients.openWindow(url));
  }

  scope.openInApp = open;

  scope.addEventListener("push", (event) => {
    const news = event.data.json();
    if (news.timer) event.waitUntil(ring(news));
  });

  /** The app was left with these counting; for a device that is alerted. */
  async function leaveNotes(timers, lost) {
    if (!(await scope.registration.pushManager.getSubscription())) return;
    await Promise.all(
      timers.map((timer) => noteFor(timer, lost.includes(timer.id))),
    );
  }

  scope.addEventListener("message", (event) => {
    const { type, timers = [], lost = [] } = event.data ?? {};
    if (type === "timers-left") {
      event.waitUntil(leaveNotes(timers, lost).catch(() => {}));
    } else if (type === "timers-here") {
      /* The page shows them now, and rings. */
      event.waitUntil(
        shown().then((all) =>
          all.forEach((one) => one.data?.timer && one.close()),
        ),
      );
    }
  });

  scope.addEventListener("notificationclick", (event) => {
    const { timer, note } = event.notification.data ?? {};
    if (!timer) return;
    event.notification.close();
    if (event.action === "more") {
      event.waitUntil(answer(timer, "more"));
    } else if (event.action === "stop") {
      event.waitUntil(answer(timer, note ? "end" : "heard"));
    } else {
      event.waitUntil(
        Promise.all([open(timer), note ? undefined : answer(timer, "heard")]),
      );
    }
  });

  /* Swiped away: whoever did has seen it. */
  scope.addEventListener("notificationclose", (event) => {
    const { timer, note } = event.notification.data ?? {};
    if (timer && !note) event.waitUntil(answer(timer, "heard"));
  });
})(self);
