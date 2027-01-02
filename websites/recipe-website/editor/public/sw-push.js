/*
 * The editor's service worker's push notifications (69n): the `push` and
 * `notificationclick` handlers, nothing else. A classic script that `sw.js`
 * loads with `importScripts`, and `test/editorPushWorker.test.ts` loads in
 * a sandbox. It answers no fetch, and keeps only which timers were answered
 * on their notification (`HEARD_CACHE`: ids and times, a day).
 *
 * A push is the editor's JSON (`controller/push/send.ts`):
 * `{v, kind, title, body?, url, tag?, timer?, run?, keepRinging?, dinner?}`,
 * `kind` one of timers, dinner, imports, curator or test. Each becomes one notification, its tag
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
 * way and for an app opened later.
 *
 * A timer shared with another of the cook's screens may be stopped there: the
 * worker asks the editor before each further alert, and closes the one that is
 * up once it no longer rings.
 *
 * Its "+5 min" button asks the editor first: the timer goes on there as a new
 * run ending five minutes later (from now, once it is done), once however
 * often it is asked. Then the
 * windows are told and it is kept, both with that run (`next`), so the page
 * counts to the same end, and its counting note says when it rings.
 * When the editor can't be reached nothing moves anywhere: the alert comes
 * back saying so, and says so for as long as it rings. An iPhone shows no
 * buttons: a tap opens the app, whose own row has them.
 *
 * A timer still counting has a note too ("timer-counting" from `TimerPush`),
 * which stays when the app is closed: silent, the time it rings (a page can't
 * draw a countdown there), with the same two buttons. The alert takes its
 * place when it rings. A tap opens the app and leaves the note; a swipe takes
 * the note away and nothing else. A timer the editor doesn't have says it
 * rings only with the app open, and the page has the alert shown itself
 * ("timer-done") if it is still awake then.
 *
 * "Eat at" on a meal plan says when to start each step ("dinner"), with
 * "Started" and "10 min late". Either is asked of the editor, which has the
 * whole meal and moves the rest of it, and its answer is kept
 * (`DINNER_CACHE`) and told to the open windows (`DinnerPush`), so the plan
 * shows the same. A quiet note says where that leaves dinner when it moved, or
 * when a late start put it behind; nothing moves then until it is tapped.
 *
 * What Android leaves to the person: the
 * sound, its volume and whether it pops up are the app's notification
 * settings there (`vibrate` and `requireInteraction` do nothing on Android).
 *
 * A tap opens `url`: a timer's recipe page already open is brought forward
 * as it is (its own timers say "Done"); otherwise an open editor window
 * goes there, else a new one opens. Only paths on this editor are opened.
 *
 * An import or curator alert opened or swiped away here is told to the
 * editor, so the account's other devices close theirs: at their next alert
 * (`seen` in it) or when the app is opened there (`src/pwa/seenAlerts.ts`).
 * A browser lets no push only close one.
 */
(function (scope) {
  /** The timers' buzz, as the page's own alarm vibrates (42c2). */
  var TIMER_VIBRATE = [400, 150, 400, 150, 400];
  var ICON = "/icons/icon-192.png";
  /** The status bar's: Android keeps only its shape. */
  var BADGE = "/icons/badge-96.png";
  /** How long a page in front has to say it rings the timer itself. */
  var ASK_MS = 1500;
  /** Between a ringing timer's alerts, and how many each push gives. */
  var RING_GAP_MS = 10000;
  var RING_ROUNDS = 3;
  /** The timers answered on their notification (`src/pwa/timerNotifications.ts` reads it). */
  var HEARD_CACHE = "timer-heard-v1";
  /** Each meal as an answer left it (`src/pwa/dinnerNotifications.ts` reads it). */
  var DINNER_CACHE = "dinner-heard-v1";
  var HEARD_FOR_MS = 24 * 60 * 60 * 1000;
  /** "+5 min", and how long the editor has to answer it. */
  var MORE_MS = 5 * 60 * 1000;
  var MORE_WAIT_MS = 8000;
  /** How long the editor has to say whether a timer still rings. */
  var STILL_WAIT_MS = 3000;
  /** The runs before it a timer names (`WAS_MAX` in `controller/push/timers.ts`). */
  var WAS_MAX = 20;
  /** The longest a timer runs (`TIMER_LONGEST_MS` in `kitchenTimers.ts`). */
  var LONGEST_MS = 24 * 60 * 60 * 1000;
  /** A name longer than this would push the time off a lock screen. */
  var NAME_MAX = 24;
  /** How long a picture has to load before its alert goes without it. */
  var IMAGE_WAIT_MS = 3000;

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

  function text(value) {
    return typeof value === "string" ? value : undefined;
  }

  function strings(value) {
    return Array.isArray(value)
      ? value.filter(function (one) {
          return typeof one === "string";
        })
      : [];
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
      body: text(message.body),
      url: safePath(message.url),
      tag: text(message.tag),
      timer: text(message.timer),
      run: text(message.run),
      was: strings(message.was),
      label: text(message.label),
      recipe: text(message.recipe),
      keepRinging: message.keepRinging === true,
      image: text(message.image) && safePath(message.image),
      at: typeof message.at === "number" ? message.at : undefined,
      seen: Array.isArray(message.seen) ? message.seen : [],
      dinner: dinnerOf(message.dinner),
    };
  }

  /** A step to start: which meal's, and what its buttons send back. */
  function dinnerOf(value) {
    if (
      !value ||
      !text(value.about) ||
      !text(value.key) ||
      typeof value.eat !== "number"
    ) {
      return undefined;
    }
    return {
      about: value.about,
      key: value.key,
      steps: strings(value.steps),
      eat: value.eat,
      what: text(value.what) || "It",
    };
  }

  /** What `showNotification` gets for a message. */
  function notificationOptions(message) {
    var options = {
      icon: ICON,
      badge: BADGE,
      data: { url: message.url, kind: message.kind },
    };
    if (message.body) options.body = message.body;
    if (message.tag) {
      options.tag = message.tag;
      options.renotify = true;
      if (message.at !== undefined) options.data.at = message.at;
    }
    if (message.kind === "timers") {
      options.vibrate = TIMER_VIBRATE;
      options.requireInteraction = true;
      if (message.timer && message.run) {
        options.data.timer = message.timer;
        options.data.run = message.run;
        options.data.message = message;
      }
      /* Two at most: Android shows no more. */
      var actions = [];
      if (message.keepRinging) actions.push({ action: "stop", title: "Stop" });
      if (message.timer && message.run && message.label) {
        actions.push({ action: "more", title: "+5 min" });
      }
      if (actions.length > 0) options.actions = actions;
    }
    return options;
  }

  /** `options`, saying why "+5 min" did nothing when it did nothing. */
  function withTrouble(options, trouble) {
    if (!trouble) return options;
    return Object.assign({}, options, {
      body: trouble,
      data: Object.assign({}, options.data, { trouble: trouble }),
    });
  }

  /** When a timer ends: a run is named by it. */
  function endOf(run) {
    var end = Number(run);
    return Number.isFinite(end) ? end : 0;
  }

  /** "6:42 PM", and the day when it isn't today. */
  function clockTime(at) {
    var date = new Date(at);
    var time = date.toLocaleTimeString([], {
      hour: "numeric",
      minute: "2-digit",
    });
    return date.toDateString() === new Date().toDateString()
      ? time
      : time + " on " + date.toLocaleDateString([], { weekday: "long" });
  }

  /** A page's timer, as the push for it would say it; null when it isn't one. */
  function timerOfPage(value) {
    if (
      !value ||
      !text(value.timer) ||
      !text(value.label) ||
      !endOf(value.run)
    ) {
      return null;
    }
    var url = safePath(value.url);
    return {
      kind: "timers",
      title: "Timer done: " + value.label,
      body: text(value.recipe),
      url: url,
      /* `timerMessage`'s, so that each takes the other's place. */
      tag: "timer:" + pathOf(url) + ":" + value.timer,
      timer: value.timer,
      run: String(value.run),
      was: [],
      label: value.label,
      recipe: text(value.recipe),
      keepRinging: value.keepRinging === true,
      lost: value.lost === true,
    };
  }

  /** The note of a timer still counting. */
  function showCounting(message, trouble) {
    var name = message.recipe || message.label;
    var long = name.length > NAME_MAX;
    var lines = [
      [message.recipe && message.label, long && name]
        .filter(Boolean)
        .join(" · "),
      trouble || (message.lost && "Rings only while the app is open."),
    ].filter(Boolean);
    return scope.registration.showNotification(
      (long ? name.slice(0, NAME_MAX - 1).trimEnd() + "…" : name) +
        " rings at " +
        clockTime(endOf(message.run)),
      {
        body: lines.join("\n"),
        icon: ICON,
        badge: BADGE,
        tag: message.tag,
        silent: true,
        actions: [
          { action: "stop", title: "Stop" },
          { action: "more", title: "+5 min" },
        ],
        data: {
          url: message.url,
          kind: "timers",
          timer: message.timer,
          run: message.run,
          message: message,
          counting: true,
        },
      },
    );
  }

  /**
   * These are counting: a note for each that hasn't one saying so. With
   * `update`, only the notes that are there are put right.
   */
  async function onCounting(timers, update) {
    for (var i = 0; i < timers.length; i++) {
      var message = timerOfPage(timers[i]);
      if (!message || (await wasHeard(message))) continue;
      /* Its alert is there already, or due now. */
      if (endOf(message.run) <= Date.now()) continue;
      if ((await shownRun(message)).length > 0) continue;
      var note = await countingNote(message.tag);
      if (note ? saysSo(note.data.message, message) : update) continue;
      await showCounting(message);
    }
  }

  /** The note of a timer still counting, if it is there. */
  async function countingNote(tag) {
    var shown = await scope.registration.getNotifications({ tag: tag });
    return shown.find(function (notification) {
      return notification.data && notification.data.counting;
    });
  }

  /** Whether a note says what `message` would: the same run, rung the same. */
  function saysSo(noted, message) {
    return (
      noted.run === message.run &&
      Boolean(noted.lost) === message.lost &&
      noted.keepRinging === message.keepRinging
    );
  }

  async function closeCounting(tag) {
    var note = tag && (await countingNote(tag));
    if (note) note.close();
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

  /**
   * Whether this run of the timer was answered on this device: it, or a later
   * one it went on as; or it goes on from one that was stopped here, the
   * editor's answer to "+5 min" having been lost.
   */
  async function wasHeard(timer) {
    if (!timer.timer || !timer.run) return false;
    try {
      var cache = await scope.caches.open(HEARD_CACHE);
      var kept = await cache.match(heardKey(timer));
      if (!kept) return false;
      var heard = await kept.json();
      return (
        heard.run === timer.run ||
        strings(heard.was).includes(timer.run) ||
        (!heard.next && strings(timer.was).includes(heard.run))
      );
    } catch {
      return false;
    }
  }

  function keepHeard(heard) {
    return keepAnswer(HEARD_CACHE, heardKey(heard), heard);
  }

  /** Keep an answer for a page opened later, and drop the old ones. */
  async function keepAnswer(name, key, answer) {
    try {
      var cache = await scope.caches.open(name);
      var keys = await cache.keys();
      for (var i = 0; i < keys.length; i++) {
        var kept = await (await cache.match(keys[i])).json();
        if (!(Date.now() - kept.at < HEARD_FOR_MS)) await cache.delete(keys[i]);
      }
      await cache.put(
        key,
        new Response(JSON.stringify(Object.assign({ at: Date.now() }, answer))),
      );
    } catch {
      /* Not kept: the editor and the open windows are still told. */
    }
  }

  /** Tell the editor to stop alerting this run of the timer. */
  async function stopPushes(timer, gone) {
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
          /* "Stop": on the screens that share it too. */
          gone: gone === true,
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
    var heard = heardOf(data, { gone: gone });
    await spread(heard);
    await stopPushes(heard, gone);
  }

  function heardOf(data, answer) {
    var was = strings(data.message && data.message.was);
    return Object.assign(
      { timer: data.timer, url: safePath(data.url), run: data.run },
      was.length > 0 ? { was: was } : {},
      answer,
    );
  }

  /** Keep an answer, and tell the open windows. Answers them. */
  async function spread(heard) {
    await keepHeard(heard);
    var windows = await editorWindows();
    windows.forEach(function (client) {
      client.postMessage(Object.assign({ type: "timer-heard" }, heard));
    });
    return windows;
  }

  /** A request to the editor, given up after `ms`. */
  async function send(path, body, ms) {
    var giveUp = new AbortController();
    var timer = setTimeout(function () {
      giveUp.abort();
    }, ms);
    try {
      var response = await scope.fetch(path, {
        method: "POST",
        headers: { "content-type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify(body),
        signal: giveUp.signal,
      });
      return {
        status: response.status,
        ok: response.ok,
        body: await response.json().catch(function () {
          return null;
        }),
      };
    } finally {
      clearTimeout(timer);
    }
  }

  /**
   * Ask the editor for five more minutes. Answers the run that waits now
   * (`next`), `{}` when the timer has gone on some other way since, or in
   * words what stopped it (`trouble`).
   */
  async function askForMore(data) {
    var message = data.message;
    var failed = "Couldn't add 5 minutes";
    var answer;
    try {
      var subscription = await scope.registration.pushManager.getSubscription();
      if (!subscription) {
        return { trouble: failed + ". Open the app to add them there." };
      }
      /* The page names a run by its end, on this device's clock. */
      var now = Date.now();
      var endsAt = Math.min(
        Math.max(now, endOf(message.run)) + MORE_MS,
        now + LONGEST_MS,
      );
      answer = await send(
        "/api/push/timer",
        {
          endpoint: subscription.endpoint,
          timer: message.timer,
          url: message.url,
          label: message.label,
          recipe: message.recipe,
          keepRinging: message.keepRinging,
          run: String(endsAt),
          from: message.run,
          was: message.was,
          remainingMs: endsAt - now,
        },
        MORE_WAIT_MS,
      );
    } catch {
      return { trouble: failed + ": the editor can't be reached." };
    }
    var body = answer.body || {};
    if (answer.ok && body.scheduled && /^\d{1,16}$/.test(body.run)) {
      return { next: body.run };
    }
    if (answer.ok && body.reason === "moved") return {};
    return {
      trouble:
        answer.status === 401
          ? failed + ": sign in to the editor first."
          : failed + ". Open the app to add them there.",
    };
  }

  /** The timers being given more time now, by page, timer and run. */
  var adding = new Map();

  function runKey(timer) {
    return heardKey(timer) + "&run=" + encodeURIComponent(timer.run);
  }

  /** "+5 min": once for each run, however often it is tapped. */
  function addTime(data) {
    if (!data || !data.message) return Promise.resolve();
    var key = runKey(data);
    var now = adding.get(key);
    if (!now) {
      now = giveMore(data).finally(function () {
        adding.delete(key);
      });
      adding.set(key, now);
    }
    return now;
  }

  async function giveMore(data) {
    if (await wasHeard(data.message)) return;
    var message = data.message;
    var answer = await askForMore(data);
    if (answer.trouble) {
      if (data.counting && endOf(message.run) > Date.now()) {
        return showCounting(message, answer.trouble);
      }
      await scope.registration.showNotification(
        message.title,
        withTrouble(notificationOptions(message), answer.trouble),
      );
      return;
    }
    if (!answer.next) return;
    var windows = await spread(
      heardOf(data, { gone: false, next: answer.next }),
    );
    /* A window in front shows it counting. */
    if (inFront(windows).length > 0) return;
    /* The alert that rings then takes its place. */
    await showCounting(
      Object.assign({}, message, {
        run: answer.next,
        was: strings(message.was).concat(message.run).slice(-WAS_MAX),
        lost: false,
      }),
    );
  }

  /** This run's alerts on the phone now (its tag is every run's), not its note. */
  async function shownRun(message) {
    var shown = await scope.registration.getNotifications({ tag: message.tag });
    return shown.filter(function (notification) {
      var data = notification.data;
      return data && data.run === message.run && !data.counting;
    });
  }

  function troubleOf(shown) {
    return shown.length > 0 ? shown[0].data.trouble : undefined;
  }

  /**
   * Close the alerts seen on another device: `seen` is `[{tag, at}]`, each
   * for one sent at `at` or before.
   */
  async function closeSeen(seen) {
    if (!Array.isArray(seen) || seen.length === 0) return;
    var shown = await scope.registration.getNotifications();
    shown.forEach(function (notification) {
      var at = notification.data && notification.data.at;
      var gone = seen.some(function (one) {
        return one && one.tag === notification.tag && at <= one.at;
      });
      if (gone) notification.close();
    });
  }

  /** An import or curator alert opened or swiped away: say so. */
  async function sawAlert(notification) {
    var data = notification.data;
    if (!data || typeof data.at !== "number" || !notification.tag) return;
    try {
      var answer = await send(
        "/api/push/seen",
        { seen: [{ tag: notification.tag, at: data.at }] },
        MORE_WAIT_MS,
      );
      await closeSeen(answer.body && answer.body.seen);
    } catch {
      /* Out of reach: the other devices keep theirs. */
    }
  }

  /** The picture's address, or undefined when it doesn't load in time. */
  async function loadedImage(path) {
    if (!path || !path.startsWith("/image/")) return undefined;
    var giveUp = new AbortController();
    var timer = setTimeout(function () {
      giveUp.abort();
    }, IMAGE_WAIT_MS);
    try {
      var response = await scope.fetch(path, {
        credentials: "same-origin",
        signal: giveUp.signal,
      });
      /* All of it, so that the browser has it when it draws the alert. */
      await response.arrayBuffer();
      return response.ok ? path : undefined;
    } catch {
      return undefined;
    } finally {
      clearTimeout(timer);
    }
  }

  function wait(ms) {
    return new Promise(function (resolve) {
      setTimeout(resolve, ms);
    });
  }

  /**
   * Whether the editor still rings this run: it may have been stopped on
   * another screen, and a browser lets no push only close an alert. Taken as
   * yes when the editor can't say, or never had it.
   */
  async function stillRings(message) {
    if (message.lost) return true;
    try {
      var subscription = await scope.registration.pushManager.getSubscription();
      if (!subscription) return true;
      var answer = await send(
        "/api/push/timer",
        {
          endpoint: subscription.endpoint,
          timer: message.timer,
          url: message.url,
          run: message.run,
          rings: true,
        },
        STILL_WAIT_MS,
      );
      return !(answer.ok && answer.body && answer.body.rings === false);
    } catch {
      return true;
    }
  }

  async function onTimer(message) {
    /* "+5 min" was tapped and the editor hasn't answered yet. */
    if (message.run) await adding.get(runKey(message));
    if (await wasHeard(message)) return stopPushes(message);
    /* Chrome lets a push show nothing only while a window is in focus. */
    if (await ringsInFront(await editorWindows(), message)) {
      return closeCounting(message.tag);
    }
    var options = notificationOptions(message);
    var trouble = message.tag && troubleOf(await shownRun(message));
    await scope.registration.showNotification(
      message.title,
      withTrouble(options, trouble),
    );
    if (!message.keepRinging || !message.tag) return;
    for (var round = 1; round < RING_ROUNDS; round++) {
      await wait(RING_GAP_MS - STILL_WAIT_MS);
      var asked =
        (await shownRun(message)).length > 0 ? stillRings(message) : true;
      await wait(STILL_WAIT_MS);
      var rings = await asked;
      /* Stopped, swiped away, or closed by the page that rings it now. */
      var shown = await shownRun(message);
      if (!rings || (await wasHeard(message))) {
        /* On another screen, or here just as a round was shown. */
        shown.forEach(function (notification) {
          notification.close();
        });
        return;
      }
      if (shown.length === 0) return;
      await scope.registration.showNotification(
        message.title,
        withTrouble(options, troubleOf(shown)),
      );
    }
  }

  /** One of a meal's notifications, with what it was shown with kept in it. */
  function showDinner(note, trouble) {
    return scope.registration.showNotification(note.title, {
      body: [trouble || note.body, note.eatAt].filter(Boolean).join("\n"),
      icon: ICON,
      badge: BADGE,
      tag: note.tag,
      actions: note.actions,
      /* A step to start sounds, and stays up; what an answer did is quiet. */
      silent: note.quiet === true,
      renotify: !note.quiet,
      requireInteraction: !note.quiet,
      data: {
        url: note.url,
        kind: "dinner",
        dinner: note.dinner,
        quiet: note.quiet === true,
        note: note,
      },
    });
  }

  function onDinner(message) {
    var late = { action: "late", title: "10 min late" };
    return showDinner({
      title: message.title,
      body: message.body,
      eatAt: "Eat at " + clockTime(message.dinner.eat),
      tag: message.tag,
      url: message.url,
      dinner: message.dinner,
      /* The oven's dial has no step to tick. */
      actions:
        message.dinner.steps.length > 0
          ? [{ action: "started", title: "Started" }, late]
          : [late],
    });
  }

  /** "Started", "10 min late", and the two that follow a late start. */
  async function answerDinner(data, did) {
    var note = data.note;
    var dinner = data.dinner;
    var answer;
    try {
      var subscription = await scope.registration.pushManager.getSubscription();
      answer =
        subscription &&
        (await send(
          "/api/push/dinner",
          {
            endpoint: subscription.endpoint,
            about: dinner.about,
            eat: dinner.eat,
            did: did,
            key: dinner.key,
            steps: dinner.steps,
          },
          MORE_WAIT_MS,
        ));
    } catch {
      return showDinner(
        note,
        "Not noted: the editor can't be reached. Try again.",
      );
    }
    if (!answer || !answer.ok) {
      return showDinner(
        note,
        answer && answer.status === 401
          ? "Not noted: sign in to the editor first."
          : "Not noted. Open the plan to do it there.",
      );
    }
    var now = answer.body && answer.body.dinner;
    if (!now || typeof now.eat !== "number") {
      return showDinner(note, "This meal's time has changed. Open the plan.");
    }
    await keepAnswer(
      DINNER_CACHE,
      scope.location.origin +
        "/__dinner-heard__?about=" +
        encodeURIComponent(now.about),
      { dinner: now },
    );
    (await editorWindows()).forEach(function (client) {
      client.postMessage({ type: "dinner-heard", dinner: now });
    });
    var next = Object.assign({}, note, {
      quiet: true,
      body: undefined,
      eatAt: undefined,
      dinner: Object.assign({}, dinner, { eat: now.eat }),
    });
    if (did === "late" || did === "move") {
      /* Everything not started moved with it, and is said again at its time. */
      await closeDinner(now.about);
      return showDinner(
        Object.assign(next, {
          title: "Moved: eat at " + clockTime(now.eat),
          body:
            typeof now.next === "number"
              ? dinner.what +
                " is at " +
                clockTime(now.next) +
                " now, and the rest moved with it."
              : "Everything not started moved with it.",
          actions: [],
        }),
      );
    }
    if (did === "started" && now.late) {
      return showDinner(
        Object.assign(next, {
          title: "About " + now.late.minutes + " min behind",
          body:
            "With every cooking time kept whole, the earliest to eat is " +
            clockTime(now.late.eat) +
            ".",
          actions: [
            { action: "move", title: "Move to " + clockTime(now.late.eat) },
            { action: "on-time", title: "Started on time" },
          ],
        }),
      );
    }
  }

  /** The meal's notifications go: their times are the ones before. */
  async function closeDinner(about) {
    (await scope.registration.getNotifications()).forEach(
      function (notification) {
        var dinner = notification.data && notification.data.dinner;
        if (dinner && dinner.about === about) notification.close();
      },
    );
  }

  async function onPush(event) {
    var message = readMessage(event.data);
    if (message.kind === "timers") return onTimer(message);
    if (message.dinner) return onDinner(message);
    var options = notificationOptions(message);
    var image = await loadedImage(message.image);
    if (image) options.image = image;
    await scope.registration.showNotification(message.title, options);
    await closeSeen(message.seen);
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
        kind === "timers" || kind === "dinner"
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

  scope.addEventListener("message", function (event) {
    var data = event.data;
    if (!data) return;
    if (data.type === "timer-counting" && Array.isArray(data.timers)) {
      event.waitUntil(onCounting(data.timers, data.update === true));
    } else if (data.type === "timer-done") {
      var message = timerOfPage(data.timer);
      if (message) event.waitUntil(onTimer(message));
    }
  });

  scope.addEventListener("notificationclick", function (event) {
    var data = event.notification.data;
    /* Still counting: the note stays for the next look. */
    if (data && data.counting && !event.action) {
      event.waitUntil(openFor(data));
      return;
    }
    event.notification.close();
    if (data && data.dinner && event.action) {
      event.waitUntil(answerDinner(data, event.action));
      return;
    }
    if (event.action === "stop") {
      event.waitUntil(answered(data, true));
      return;
    }
    if (event.action === "more") {
      event.waitUntil(addTime(data));
      return;
    }
    event.waitUntil(
      Promise.all([
        openFor(data),
        answered(data, false),
        sawAlert(event.notification),
      ]),
    );
  });

  /* Swiped away: only the person does that, never `close()` or a newer one. */
  scope.addEventListener("notificationclose", function (event) {
    if (event.notification.data && event.notification.data.counting) return;
    event.waitUntil(
      Promise.all([
        answered(event.notification.data, false),
        sawAlert(event.notification),
      ]),
    );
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
