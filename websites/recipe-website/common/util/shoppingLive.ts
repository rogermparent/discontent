/**
 * The page's end of the shopping list's change stream (`docs/shopping-live.md`):
 * hears that the list changed on another device, and has the page read it
 * again. Outside React, so it is tested with a fake stream and fake timers.
 *
 * - The stream carries **versions**, never the list. A version other than
 *   the one shown is a read, through the page's own `load`.
 * - **Never while this device's changes are being sent.** A read then would
 *   race their answer, and whichever was older could land last: a tick made
 *   here, or one just heard, would come back undone. The read waits for the
 *   answer.
 * - **An answer to this device's own write is not a version.** It may be
 *   older than a read that landed before it, so after one the list is read
 *   once more.
 * - Without a stream (an old browser, a proxy that holds it back, the editor
 *   out of reach) the page reads when it is shown again and when it comes
 *   back online, as it always did.
 */

/** `event:` of a list's version. */
export const SHOPPING_EVENT = "version";
/** `event:` of how many pages listen to the list, this one counted. */
export const SHOPPING_HERE_EVENT = "here";
/** `event:` of a line still open. */
export const SHOPPING_PING_EVENT = "ping";
/** How often the editor pings. */
export const SHOPPING_PING_MS = 20_000;
/** Nothing at all for this long is a dead line: a phone changed networks. */
export const SILENT_MS = 50_000;
/** After a line broke, how long until the next try: longer each time. */
export const RECONNECT_MS = [1_000, 3_000, 10_000, 30_000, 60_000] as const;
/** After a read failed with the line still open, how long until another. */
export const REREAD_MS = 5_000;
const MAX_REREADS = 3;

/** The part of `EventSource` used here. */
export interface EventStream {
  addEventListener(type: string, listener: (event: Event) => void): void;
  close(): void;
}

/** What a read came to: `dropped`, a later write's answer landed first. */
export type LiveRead = "applied" | "dropped" | "failed";

/** What the page does with what is heard (`bind`). */
export interface ShoppingLivePage {
  /**
   * Read the list and show it (`holds` says which version that was).
   * `news`: the list shown was up to date until now, so what differs has
   * just been changed somewhere else. Not so for a page that comes back to a
   * list changed an hour ago.
   */
  read(news: boolean): Promise<LiveRead>;
  /** The editor is there: a line has opened. */
  onOpen?(): void;
  /** How many pages have the list in view; undefined, nobody says. */
  onHere?(pages: number | undefined): void;
}

export interface ShoppingLiveOptions {
  /** The list's stream: named by the page's hook alone (67t's seam). */
  url: string;
  /** Undefined: no `EventSource` here, and nothing is ever heard. */
  connect?(url: string): EventStream | undefined;
}

function browserStream(url: string): EventStream | undefined {
  return typeof EventSource === "undefined" ? undefined : new EventSource(url);
}

export class ShoppingLive {
  private stream: EventStream | undefined;
  private wantsOpen = false;
  private tries = 0;
  private rereads = 0;
  private retryTimer: ReturnType<typeof setTimeout> | undefined;
  private silentTimer: ReturnType<typeof setTimeout> | undefined;
  private rereadTimer: ReturnType<typeof setTimeout> | undefined;
  /** The newest version heard. */
  private heardVersion: string | undefined;
  /** The version shown; undefined once a write's answer is over it. */
  private shown: string | undefined;
  /** Since this line opened, the list shown has been the one heard of. */
  private level = false;
  private sending = false;
  private reading = false;
  /** How many of this device's own answers have been shown. */
  private answers = 0;
  private page: ShoppingLivePage | undefined;

  constructor(private readonly options: ShoppingLiveOptions) {}

  /** The page's own read, as it now is. */
  bind(page: ShoppingLivePage): void {
    this.page = page;
  }

  /** The page is in view: listen. */
  open(): void {
    this.wantsOpen = true;
    if (!this.stream) this.connect();
  }

  /** Hidden, offline or gone: stop. */
  close(): void {
    this.wantsOpen = false;
    this.tries = 0;
    this.drop();
  }

  /** The state shown is this version (undefined: the server didn't say). */
  holds(version: string | undefined): void {
    this.shown = version;
  }

  /** An answer to this device's own write is shown, over whatever was. */
  answered(): void {
    this.answers += 1;
    this.shown = undefined;
    this.settle();
  }

  /** Whether this device's changes are on their way to the editor now. */
  setSending(sending: boolean): void {
    if (sending === this.sending) return;
    this.sending = sending;
    if (!sending) this.settle();
  }

  private connect(): void {
    clearTimeout(this.retryTimer);
    this.retryTimer = undefined;
    let stream: EventStream | undefined;
    try {
      stream = (this.options.connect ?? browserStream)(this.options.url);
    } catch {
      stream = undefined;
    }
    if (!stream) return;
    this.stream = stream;
    const mine = (run: (event: Event) => void) => (event: Event) => {
      if (this.stream === stream) run(event);
    };
    const alive = () => {
      this.tries = 0;
      clearTimeout(this.silentTimer);
      this.silentTimer = setTimeout(() => this.lost(), SILENT_MS);
    };
    /* A line that never opens is dead too. */
    this.silentTimer = setTimeout(() => this.lost(), SILENT_MS);
    stream.addEventListener(
      "open",
      mine(() => this.page?.onOpen?.()),
    );
    stream.addEventListener(SHOPPING_PING_EVENT, mine(alive));
    stream.addEventListener(
      SHOPPING_EVENT,
      mine((event) => {
        alive();
        const version = (event as MessageEvent<unknown>).data;
        if (typeof version !== "string" || !version) return;
        this.heardVersion = version;
        this.rereads = 0;
        this.settle();
      }),
    );
    stream.addEventListener(
      SHOPPING_HERE_EVENT,
      mine((event) => {
        const pages = Number((event as MessageEvent<unknown>).data);
        if (Number.isInteger(pages) && pages > 0) this.page?.onHere?.(pages);
      }),
    );
    stream.addEventListener(
      "error",
      mine(() => this.lost()),
    );
  }

  /** The line broke, or went silent: another in a while. */
  private lost(): void {
    this.drop();
    if (!this.wantsOpen) return;
    const wait = RECONNECT_MS[Math.min(this.tries, RECONNECT_MS.length - 1)];
    this.tries += 1;
    this.retryTimer = setTimeout(() => {
      this.retryTimer = undefined;
      if (this.wantsOpen && !this.stream) this.connect();
    }, wait);
  }

  private drop(): void {
    clearTimeout(this.retryTimer);
    clearTimeout(this.silentTimer);
    clearTimeout(this.rereadTimer);
    this.retryTimer = undefined;
    this.rereadTimer = undefined;
    const stream = this.stream;
    this.stream = undefined;
    stream?.close();
    /* Said again when the next line opens. */
    this.heardVersion = undefined;
    this.level = false;
    if (stream) this.page?.onHere?.(undefined);
  }

  /** Read the list if what is shown is not what was last heard. */
  private settle(): void {
    if (!this.page || this.reading || this.sending) return;
    if (this.heardVersion === undefined) return;
    if (this.heardVersion === this.shown) {
      this.level = true;
      return;
    }
    void this.readOnce(this.page, this.heardVersion);
  }

  private async readOnce(page: ShoppingLivePage, asked: string): Promise<void> {
    clearTimeout(this.rereadTimer);
    this.rereadTimer = undefined;
    this.reading = true;
    const answers = this.answers;
    let result: LiveRead;
    try {
      result = await page.read(this.level);
    } catch {
      result = "failed";
    } finally {
      this.reading = false;
    }
    if (result === "failed") {
      /* The next line, or the next change, asks again; meanwhile, a few. */
      if (!this.stream || this.rereads >= MAX_REREADS) return;
      this.rereads += 1;
      this.rereadTimer = setTimeout(() => this.settle(), REREAD_MS);
      return;
    }
    if (
      result === "applied" &&
      this.heardVersion === asked &&
      this.answers === answers
    ) {
      /* Read after it was heard, so that version or a later one. */
      this.shown = this.shown ?? asked;
      this.heardVersion = this.shown;
      this.level = true;
      return;
    }
    this.settle();
  }
}
