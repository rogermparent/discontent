/*
 * The editor's service worker's push notifications (69n): the `push` and
 * `notificationclick` handlers, nothing else. A classic script that `sw.js`
 * loads with `importScripts`, and `test/editorPushWorker.test.ts` loads in
 * a sandbox. It keeps nothing and answers no fetch.
 *
 * A push is the editor's JSON (`controller/push/send.ts`):
 * `{v, kind, title, body?, url, tag?, timer?}`, `kind` one of timers,
 * imports, curator or test. Each becomes one notification, its tag
 * replacing an older one of the same tag — except a timer whose recipe page
 * is in front and still holds that timer: the page's own alarm rings
 * (42c2), so nothing is doubled. The page is asked ("timer-ringing?", the
 * registrar's `TimerPush` answers); a page reloaded since, which lost its
 * timers, or one that doesn't answer within `ASK_MS`, gets the
 * notification.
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
  function inFront(windows, url) {
    var path = pathOf(url);
    return windows.filter(function (client) {
      return (
        client.focused &&
        client.visibilityState === "visible" &&
        pathOf(client.url) === path
      );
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
    var front = inFront(windows, message.url);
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

  async function onPush(event) {
    var message = readMessage(event.data);
    if (message.kind === "timers") {
      var windows = await editorWindows();
      /* Chrome lets a push show nothing only while a window is in focus. */
      if (await ringsInFront(windows, message)) return;
    }
    await scope.registration.showNotification(
      message.title,
      notificationOptions(message),
    );
  }

  /**
   * Where a tap goes: the window already on that page (a timer's recipe,
   * whatever its search), else any editor window taken there, else a new
   * one.
   */
  async function openFor(data) {
    var url = safePath(data && data.url);
    var kind = data && data.kind;
    var windows = await editorWindows();
    var path = pathOf(url);
    var target = null;
    for (var i = 0; i < windows.length; i++) {
      var client = windows[i];
      var same =
        kind === "timers"
          ? pathOf(client.url) === path
          : safePath(client.url) === url;
      if (same) {
        target = client;
        break;
      }
    }
    if (target) return target.focus();
    for (var j = 0; j < windows.length; j++) {
      var other = windows[j];
      if (typeof other.navigate !== "function") continue;
      try {
        var moved = await other.navigate(url);
        if (moved) return moved.focus();
      } catch {
        /* Not this worker's page: open a new window instead. */
      }
    }
    return scope.clients.openWindow(url);
  }

  scope.addEventListener("push", function (event) {
    event.waitUntil(onPush(event));
  });

  scope.addEventListener("notificationclick", function (event) {
    event.notification.close();
    event.waitUntil(openFor(event.notification.data));
  });

  scope.swPush = {
    readMessage: readMessage,
    notificationOptions: notificationOptions,
    inFront: inFront,
    safePath: safePath,
    ASK_MS: ASK_MS,
  };
})(self);
