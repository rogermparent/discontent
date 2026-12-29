/*
 * The deadlines' part of the service worker. When a todo is due, the server's
 * push (`packages/todo-collection/server/dueClock.ts`) starts it, once, and the
 * alert stays until it is answered or swiped away.
 *
 * "Done" and "Tomorrow" are the changes a page would make, sent to where a page
 * sends what waited on it. A push gets through anywhere, and the app may answer
 * only at home: then the answer waits here, the alert says so, and the next
 * page that is opened takes it along (`todo-collection/components/waiting.ts`).
 */
(function (scope) {
  const ADDRESS = "/api/change";
  const ANSWERS = "due-answers";
  const REACH_MS = 8_000;

  const two = (number) => String(number).padStart(2, "0");
  /** A day here, so many after today, as a todo keeps it. */
  const day = (after = 0) => {
    const at = new Date(Date.now());
    at.setDate(at.getDate() + after);
    return `${at.getFullYear()}-${two(at.getMonth() + 1)}-${two(at.getDate())}`;
  };
  const tagOf = ({ id }) => `due:${id}`;

  /** "Due today", "Due today, 5:00 PM", or since when, on a phone that was off. */
  function whenOf({ deadline }) {
    const time = deadline.slice(11);
    const at = new Date(`${deadline.slice(0, 10)}T${time || "12:00"}`);
    const clock =
      time &&
      `, ${at.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}`;
    return deadline.startsWith(day())
      ? `Due today${clock}`
      : `Was due ${at.toLocaleDateString([], { weekday: "short", month: "short", day: "numeric" })}${clock}`;
  }

  const alertFor = (due) =>
    scope.registration.showNotification(due.title, {
      body: `${whenOf(due)} · ${due.list}`,
      tag: tagOf(due),
      requireInteraction: true,
      icon: "/icons/192.png",
      actions: [
        { action: "done", title: "Done" },
        { action: "tomorrow", title: "Tomorrow" },
      ],
      data: { due },
      /* Several at the same moment ring as one. */
      ...(due.quiet
        ? { silent: true }
        : { renotify: true, vibrate: [300, 150, 300] }),
    });

  const noteFor = (due, title, body) =>
    scope.registration.showNotification(title, {
      body,
      tag: tagOf(due),
      silent: true,
      icon: "/icons/192.png",
      data: { due, note: true },
    });

  const changeFor = ({ id, deadline, repeat }, action) =>
    action === "tomorrow"
      ? {
          name: "postpone",
          args: [id, deadline, day(1) + deadline.slice(10)],
        }
      : repeat
        ? { name: "doneFor", args: [id, deadline, day()] }
        : { name: "setDone", args: [id, true] };

  async function answer(due, action) {
    const change = changeFor(due, action);
    const body = JSON.stringify({ at: Date.now(), change });
    const kept = await caches.open(ANSWERS);
    /* First, so it isn't lost if the phone stops this half way. */
    await kept.put(`/${due.id}`, new Response(body));
    const outcome = await fetch(ADDRESS, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body,
      signal: AbortSignal.timeout(REACH_MS),
    })
      .then((response) => (response.ok ? response.json() : undefined))
      .catch(() => undefined);
    if (!outcome) {
      await noteFor(
        due,
        `${due.title}: ${action === "tomorrow" ? "tomorrow" : "done"}, not sent yet`,
        "Open the app when it’s in reach, and it is.",
      );
      return;
    }
    await kept.delete(`/${due.id}`);
    if (outcome.error) await noteFor(due, due.title, outcome.error);
  }

  scope.addEventListener("push", (event) => {
    const { due } = event.data.json();
    if (due) event.waitUntil(alertFor(due));
  });

  scope.addEventListener("notificationclick", (event) => {
    const { due } = event.notification.data ?? {};
    if (!due) return;
    event.notification.close();
    event.waitUntil(
      event.action ? answer(due, event.action) : scope.openInApp(due),
    );
  });
})(self);
