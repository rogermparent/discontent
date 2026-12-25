"use client";

/*
 * This device's import and curator notifications, once the app is in front:
 * one whose page is open now is closed and the editor told, and so is one
 * already seen on another device (`controller/push/seen.ts`). With none
 * showing, nothing is asked. The service worker does the same for a tap or a
 * swipe (`public/sw-push.js`).
 */

interface AlertData {
  url?: unknown;
  at?: unknown;
}

interface SeenAlert {
  tag: string;
  at: number;
}

export async function clearSeenAlerts(): Promise<void> {
  if (document.visibilityState !== "visible") return;
  try {
    const registration = await navigator.serviceWorker?.getRegistration("/");
    const showing = ((await registration?.getNotifications()) ?? []).flatMap(
      (notification) => {
        const { url, at } = (notification.data ?? {}) as AlertData;
        return typeof at === "number" && notification.tag
          ? [{ notification, url, tag: notification.tag, at }]
          : [];
      },
    );
    if (showing.length === 0) return;
    const here = window.location.pathname;
    const mine = showing.filter(({ url }) => url === here);
    mine.forEach(({ notification }) => notification.close());
    const response = await fetch("/api/push/seen", {
      method: "POST",
      headers: { "content-type": "application/json" },
      credentials: "same-origin",
      body: JSON.stringify({ seen: mine.map(({ tag, at }) => ({ tag, at })) }),
    });
    if (!response.ok) return;
    const { seen } = (await response.json()) as { seen: SeenAlert[] };
    for (const { notification, tag, at } of showing) {
      if (seen.some((one) => one.tag === tag && at <= one.at)) {
        notification.close();
      }
    }
  } catch {
    /* No worker, or the editor out of reach: they stay until the next time. */
  }
}
