/*
 * The editor's service worker's push notifications (69n): the `push` and
 * `notificationclick` handlers, nothing else. A classic script that `sw.js`
 * loads with `importScripts`, and `test/editorPushWorker.test.ts` loads in
 * a sandbox. It answers no fetch, and keeps only which timers were answered
 * on their notification (`HEARD_CACHE`: ids and times, a day).
 *
 * A push is the editor's JSON (`controller/push/send.ts`):
 * `{v, kind, title, body?, url, tag?, timer?, run?, keepRinging?}`, `kind` one of timers,
 * imports, curator or test. Each becomes one notification, its tag
 * replacing an older one of the same tag — except a timer that a window in
 * front still holds, on whatever page (70c): its own alarm rings (42c2), so
 * nothing is doubled. The window is asked ("timer-ringing?", the
 * registrar's `TimerPush` answers); one reloaded since, which lost its
 * timers, or one that doesn't answer within `ASK_MS`, gets the
 * notification.
 *
 * A timer with `keepRinging` alerts until it is stopped. Each push shows it
 * and alerts again every `RING_GAP_MS` while the notification is still there
 * (`RING_ROUNDS` times in all: Chrome ends a push's work after 90 seconds);
 * the editor pushes again every 30 seconds, which also wakes a locked phone.
 * Its Stop button, a tap or a swipe ends it: the editor is told, open
 * windows are told ("timer-heard"), and it is kept, for a push already on its
 * way and for an app opened later. What Android leaves to the person: the
 * sound, its volume and whether it pops up are the app's notification
 * settings there (`vibrate` and `requireInteraction` do nothing on Android).
 *
 * A tap opens `url`: a timer's recipe page already open is brought forward
 * as it is (its own timers say "Done"); otherwise an open editor window
 * goes there, else a new one opens. Only paths on this editor are opened.
 */
(function (scope) {
  /** The timers' buzz, as the page's own alarm vibrates (42c2). */
  var TIMER_VIBRATE = [400, 150, 400, 150, 400];
  var ICON = "/icons/icon-192.png";
  /** How long a page in front has to say it rings the timer itself. */
  var ASK_MS = 1500;
  /** Between a ringing timer's alerts, and how many each push gives. */
  var RING_GAP_MS = 10000;
  var RING_ROUNDS = 3;
  /** The timers answered on their notification (`src/pwa/timerNotifications.ts` reads it). */
  var HEARD_CACHE = "timer-heard-v1";
  var HEARD_FOR_MS = 24 * 60 * 60 * 1000;

  /** A path on this editor, or "/" for anything else. */
  function safePath(url) {
    if (typeof url !== "string") return "/";
    try {
      var parsed = new URL(url, scope.location.origin);
      if (parsed.origin !== scope.location.origin) return "/";
      return parsed.pathname + parsed.search + parsed.hash;
    } catch {
      return "/";
    }
  }

  /** The push's message, or a plain one when it can't be read. */
  function readMessage(data) {
    var message;
    try {
      message = data ? data.json() : undefined;
    } catch {
      message = undefined;
    }
    if (!message || typeof message.title !== "string") {
      return { kind: "unknown", title: "Recipe editor", url: "/" };
    }
    return {
      kind: typeof message.kind === "string" ? message.kind : "unknown",
      title: message.title,
      body: typeof message.body === "string" ? message.body : undefined,
      url: safePath(message.url),
      tag: typeof message.tag === "string" ? message.tag : undefined,
      timer: typeof message.timer === "string" ? message.timer : undefined,
      run: typeof message.run === "string" ? message.run : undefined,
      keepRinging: message.keepRinging === true,
    };
  }

  /** What `showNotification` gets for a message. */
  function notificationOptions(message) {
    var options = {
      icon: ICON,
      data: { url: message.url, kind: message.kind },
    };
    if (message.body) options.body = message.body;
    if (message.tag) {
      options.tag = message.tag;
      options.renotify = true;
    }
    if (message.kind === "timers") {
      options.vibrate = TIMER_VIBRATE;
      options.requireInteraction = true;
      if (message.timer && message.run) {
        options.data.timer = message.timer;
        options.data.run = message.run;
      }
      if (message.keepRinging) {
        options.actions = [{ action: "stop", title: "Stop" }];
      }
    }
    return options;
  }

  function pathOf(url) {
    try {
      return new URL(url, scope.location.origin).pathname;
    } catch {
      return "";
    }
  }

  /** The windows showing `url`'s page, focused and visible: the person is on it. */
  function inFront(windows) {
    return windows.filter(function (client) {
      return client.focused && client.visibilityState === "visible";
    });
  }

  /** Ask a page, with a reply port; its answer, or null after `ms`. */
  function ask(client, message, ms) {
    return new Promise(function (resolve) {
      var settled = false;
      var channel = new MessageChannel();
      var timer = null;
      var finish = function (answer) {
        if (settled) return;
        settled = true;
        if (timer !== null) clearTimeout(timer);
        channel.port1.close();
        resolve(answer);
      };
      channel.port1.onmessage = function (event) {
        finish(event.data || null);
      };
      timer = setTimeout(function () {
        finish(null);
      }, ms);
      try {
        client.postMessage(message, [channel.port2]);
      } catch {
        finish(null);
      }
    });
  }

  /** Whether a page in front rings this timer itself. */
  async function ringsInFront(windows, message) {
    var front = inFront(windows);
    for (var i = 0; i < front.length; i++) {
      var answer = await ask(
        front[i],
        { type: "timer-ringing?", timer: message.timer, url: message.url },
        ASK_MS,
      );
      if (answer && answer.ringing === true) return true;
    }
    return false;
  }

  function editorWindows() {
    return scope.clients.matchAll({
      type: "window",
      includeUncontrolled: true,
    });
  }

  /** A timer's place in `HEARD_CACHE`: one per page and timer. */
  function heardKey(timer) {
    return (
      scope.location.origin +
      "/__timer-heard__?page=" +
      encodeURIComponent(pathOf(timer.url)) +
      "&timer=" +
      encodeURIComponent(timer.timer)
    );
  }

  /** Whether this run of the timer was answered on this device. */
  async function wasHeard(timer) {
    if (!timer.timer || !timer.run) return false;
    try {
      var cache = await scope.caches.open(HEARD_CACHE);
      var kept = await cache.match(heardKey(timer));
      return !!kept && (await kept.json()).run === timer.run;
    } catch {
      return false;
    }
  }

  async function keepHeard(heard) {
    try {
      var cache = await scope.caches.open(HEARD_CACHE);
      var keys = await cache.keys();
      for (var i = 0; i < keys.length; i++) {
        var kept = await (await cache.match(keys[i])).json();
        if (!(Date.now() - kept.at < HEARD_FOR_MS)) await cache.delete(keys[i]);
      }
      await cache.put(
        heardKey(heard),
        new Response(JSON.stringify(Object.assign({ at: Date.now() }, heard))),
      );
    } catch {
      /* Not kept: the editor and the open windows are still told. */
    }
  }

  /** Tell the editor to stop alerting this run of the timer. */
  async function stopPushes(timer) {
    try {
      var subscription = await scope.registration.pushManager.getSubscription();
      if (!subscription) return;
      await scope.fetch("/api/push/timer", {
        method: "DELETE",
        headers: { "content-type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({
          endpoint: subscription.endpoint,
          timer: timer.timer,
          url: timer.url,
          run: timer.run,
        }),
      });
    } catch {
      /* Out of reach: its next push finds the timer answered, and asks again. */
    }
  }

  /**
   * A timer was answered on its notification: quiet everywhere, and with
   * `gone` (Stop) taken off the page too.
   */
  async function answered(data, gone) {
    if (!data || !data.timer || !data.run) return;
    var heard = {
      timer: data.timer,
      url: safePath(data.url),
      run: data.run,
      gone: gone,
    };
    await keepHeard(heard);
    var windows = await editorWindows();
    windows.forEach(function (client) {
      client.postMessage(Object.assign({ type: "timer-heard" }, heard));
    });
    await stopPushes(heard);
  }

  function wait(ms) {
    return new Promise(function (resolve) {
      setTimeout(resolve, ms);
    });
  }

  async function onTimer(message) {
    if (await wasHeard(message)) return stopPushes(message);
    /* Chrome lets a push show nothing only while a window is in focus. */
    if (await ringsInFront(await editorWindows(), message)) return;
    var options = notificationOptions(message);
    await scope.registration.showNotification(message.title, options);
    if (!message.keepRinging || !message.tag) return;
    for (var round = 1; round < RING_ROUNDS; round++) {
      await wait(RING_GAP_MS);
      /* Stopped, swiped away, or closed by the page that rings it now. */
      var shown = await scope.registration.getNotifications({
        tag: message.tag,
      });
      if (await wasHeard(message)) {
        /* Stopped just as a round was shown. */
        shown.forEach(function (notification) {
          notification.close();
        });
        return;
      }
      if (shown.length === 0) return;
      await scope.registration.showNotification(message.title, options);
    }
  }

  async function onPush(event) {
    var message = readMessage(event.data);
    if (message.kind === "timers") return onTimer(message);
    await scope.registration.showNotification(
      message.title,
      notificationOptions(message),
    );
  }

  /**
   * Where a tap goes: a window already on that page, focused — for a timer
   * its recipe whatever the search, for an alert exactly its link — else a
   * new window. A timer no recipe started brings any window forward. A window in use is never taken somewhere else.
   */
  async function openFor(data) {
    var url = safePath(data && data.url);
    var kind = data && data.kind;
    var windows = await editorWindows();
    var path = pathOf(url);
    for (var i = 0; i < windows.length; i++) {
      var client = windows[i];
      var same =
        kind === "timers"
          ? pathOf(client.url) === path
          : safePath(client.url) === url;
      if (same) return client.focus();
    }
    /* A timer of the cook's own has no page of its own: any window does. */
    if (kind === "timers" && path === "/" && windows.length > 0) {
      return windows[0].focus();
    }
    return scope.clients.openWindow(url);
  }

  scope.addEventListener("push", function (event) {
    event.waitUntil(onPush(event));
  });

  scope.addEventListener("notificationclick", function (event) {
    var data = event.notification.data;
    event.notification.close();
    if (event.action === "stop") {
      event.waitUntil(answered(data, true));
      return;
    }
    event.waitUntil(Promise.all([openFor(data), answered(data, false)]));
  });

  /* Swiped away: only the person does that, never `close()` or a newer one. */
  scope.addEventListener("notificationclose", function (event) {
    event.waitUntil(answered(event.notification.data, false));
  });

  scope.swPush = {
    readMessage: readMessage,
    notificationOptions: notificationOptions,
    inFront: inFront,
    safePath: safePath,
    ASK_MS: ASK_MS,
    RING_GAP_MS: RING_GAP_MS,
  };
})(self);
