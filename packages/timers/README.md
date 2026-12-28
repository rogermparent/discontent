# @discontent/timers

Timers that a whole home shares, and that ring on a phone which is locked or has
closed the app. The todo app ([`websites/todo`](../../websites/todo)) has them.
The recipe editor's kitchen timers, which are a device's own, share the alarm's
sound (`alarm.ts`), the words for a time (`time.ts`) and the check on where a
push may be sent (`server/endpoint.ts`).

## How it works

- **A timer says when it ends** (`timer.ts`), not how long is left, so a device
  that slept is right when it wakes. Of two changes to one, the later stands.
- **The server has them all** (`server/board.ts`), in a file, so a restart loses
  none. It goes by its own clock, whatever a phone's says.
- **When one ends, every device that asked is told** by Web Push
  (`server/phones.ts`), which wakes a locked phone: again every 30 seconds, for
  ten minutes at most, until one of them hears it. The keys are made the first
  time and kept beside the timers.
- **The service worker** (`websites/todo/public/sw-timers.js`) shows the alert,
  repeats it every 10 seconds between two pushes, and answers Stop and +5 min
  with the app closed.
- **An open page** (`client/useTimerWatch.ts`) rings by itself, and asks every
  10 seconds how the timers stand. What is done out of reach waits on the
  device, and until it is sent the page says that only it will ring.

- **A device says where it is, and when a deadline without a time rings on it**
  (`client/alerts.ts`), for a site that has more to tell than timers.
  `Phones.send` tells one device of anything; the todo app's deadlines use it.

What no web app can do: sound like an alarm clock on a silenced phone, or count
down on the lock screen. When the app is left, a silent note says when each
timer rings instead.

## Putting it in a site

1. Make them once a server: `createHomeTimers({ folder, signedIn })`, with a
   private folder, and whether a phone's sign-in still stands. Call
   `board.start()` from `instrumentation.ts`.
2. Answer `POST`, `PUT` and `DELETE` of `/api/timers` with `answerTimers`, after
   checking who asks and from where.
3. Load `sw-timers.js` in the service worker.
4. Put one `TimerTray` on each page, `TimerControls` where a timer is started,
   and `AlertsSetting` where a device's settings are. Before signing out, call
   `turnOffAlerts` and `forgetTimers`.
