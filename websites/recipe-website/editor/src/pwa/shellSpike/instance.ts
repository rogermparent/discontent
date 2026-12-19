/**
 * 70a spike: one app window, framework-free.
 *
 * The first app window holds a Web Lock for as long as it lives. A second
 * one (a context menu's "Open in new window", a link from another app, a
 * launch with no `launch_handler`) finds the lock taken, sends its URL to
 * the holder over a BroadcastChannel, waits for the holder's ack and closes
 * itself. A window opened that way has one history entry, which makes it
 * script-closable (measured, 70a). With no ack (the holder is gone or
 * stuck) it stays and waits its turn for the lock.
 *
 * An explicit window (70b's "Open in new window") never hands off: it is
 * `explicit` and keeps its own tabs.
 */

export type InstanceRole = "primary" | "secondary" | "explicit";

type Message =
  { type: "handoff"; id: string; url: string } | { type: "ack"; id: string };

export type InstanceOptions = {
  /** The lock's and the channel's name; one per app. */
  name: string;
  /** This window was opened on purpose as another window. */
  explicit: boolean;
  /** The primary's side: a second window's page, to open as a tab. */
  onHandoff: (url: string) => void;
  /** The secondary's side: the primary took the page; close this window. */
  close: () => void;
  /** Called when this window's role is known (and if it changes). */
  onRole?: (role: InstanceRole) => void;
  /** How long a secondary waits for the ack before staying. */
  ackTimeoutMs?: number;
};

export function claimInstance(options: InstanceOptions): () => void {
  if (options.explicit) {
    options.onRole?.("explicit");
    return () => {};
  }
  const channel = new BroadcastChannel(`${options.name}:instance`);
  const controller = new AbortController();
  let primary = false;
  /* Resolving it lets the lock go (a teardown; React's dev remount). */
  let release = () => {};
  let torn = false;
  const hold = () =>
    new Promise<void>((resolve) => {
      release = resolve;
    });

  channel.addEventListener("message", (event: MessageEvent<Message>) => {
    const message = event.data;
    if (primary && message?.type === "handoff") {
      channel.postMessage({ type: "ack", id: message.id } satisfies Message);
      options.onHandoff(message.url);
    }
  });

  const becomePrimary = () =>
    navigator.locks.request(
      `${options.name}:primary`,
      { signal: controller.signal },
      () => {
        if (torn) return;
        primary = true;
        options.onRole?.("primary");
        /* Held until the page goes: the browser releases it then. */
        return hold();
      },
    );

  void navigator.locks.request(
    `${options.name}:primary`,
    { ifAvailable: true },
    async (lock) => {
      if (torn) return;
      if (lock) {
        primary = true;
        options.onRole?.("primary");
        return hold();
      }
      options.onRole?.("secondary");
      const id = crypto.randomUUID();
      const acked = await new Promise<boolean>((resolve) => {
        const timer = setTimeout(
          () => resolve(false),
          options.ackTimeoutMs ?? 1500,
        );
        channel.addEventListener("message", (event: MessageEvent<Message>) => {
          if (event.data?.type === "ack" && event.data.id === id) {
            clearTimeout(timer);
            resolve(true);
          }
        });
        channel.postMessage({
          type: "handoff",
          id,
          url: location.href,
        } satisfies Message);
      });
      if (torn) return;
      if (acked) {
        options.close();
        return;
      }
      /* Nobody answered: stay, and take over when the lock frees. */
      void becomePrimary().catch(() => {});
    },
  );

  return () => {
    torn = true;
    controller.abort();
    release();
    primary = false;
    channel.close();
  };
}
