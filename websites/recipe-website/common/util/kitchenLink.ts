/**
 * This screen's end of cooking on several (`docs/cook-another-screen.md`): it
 * says what is on the go here, hears what is on another of the person's
 * screens, and keeps the two the same once one has carried on from the other.
 * Outside React, so it is tested with a fake editor and a store of its own.
 *
 * - **What is here is where it always was**: the dishes, ticks, scale and swaps
 *   in the app's stored state, the timers with their host. This reads and
 *   writes those, and holds nothing of its own but what the editor last said
 *   of each (`known`).
 * - **On its own, a screen is right about itself.** The editor has a copy, for
 *   another screen to carry on with, and nothing it says changes anything here.
 * - **In a shared kitchen the editor is**, but for what was changed here and
 *   not sent yet, which is kept over a reload (`unsent`). One changed on both
 *   is made one (`mergeShared`).
 * - **What is only out of date is no change.** An entry that ran out after 12
 *   hours, a timer a reload lost and a sign-out take nothing off another
 *   screen: only what the person did here is sent.
 */
import { clockCarried } from "../components/View/Ticks/cookClock";
import type { AppState } from "../state/appState";
import {
  cookClock,
  cookingNow,
  cookingScreen,
  cookProgress,
  recipeScale,
  swapsToday,
  type CookingDish,
  type CookingScreen,
} from "../state/kinds";
import {
  COOKING_MS,
  dishEntryKey,
  entryAbout,
  fromSharedTimer,
  isDishKey,
  mergeShared,
  readSharedTimer,
  sameShared,
  shiftShared,
  timerEntryKey,
  toSharedTimer,
  worthCarryingOn,
  type CookingAnswer,
  type CookingChange,
  type CookingVisit,
  type OtherKitchen,
  type ScreenKind,
  type SharedDish,
  type SharedEntry,
  type SharedKitchen,
  type SharedTimer,
  type SharedValue,
} from "./cookingShare";
import type { KitchenTimer } from "./kitchenTimers";

/** A timer as it should now be here; without one, gone. */
export interface TimerShareChange {
  id: string;
  timer?: KitchenTimer;
}

/** Where this window's timers are (`View/Timers`). */
export interface TimerShareHost {
  timers(): readonly KitchenTimer[];
  apply(changes: readonly TimerShareChange[]): void;
}

export interface KitchenOffer {
  /** The kitchen to carry on in. */
  id: string;
  on: ScreenKind;
  dishes: SharedDish[];
  timers: SharedTimer[];
}

/** What there is to show. */
export interface KitchenLinkView {
  offer?: KitchenOffer;
  /** The screens this one cooks with. */
  with: readonly ScreenKind[];
}

export interface KitchenLinkOptions {
  state: AppState;
  /** Whose cooking this is (`appState().person()`). */
  owner: string;
  kind: ScreenKind;
  /** Sends a visit; undefined: the editor can't be reached now. */
  send(
    visit: Omit<CookingVisit, "screen">,
    screen: { id: string; kind: ScreenKind },
    how: { leaving: boolean },
  ): Promise<CookingAnswer | undefined>;
  /** Whether this window, of the device's, takes in another screen's timers. */
  takesTimers(): boolean;
  /** Before a dish is carried on here: what this device remembers of the
   * recipe's alternatives must not stand over the pick it is cooked on. */
  carriesOn?(slug: string): void;
  now?: () => number;
  /** When the page opened: a timer older than it was brought back. */
  openedAt?: number;
}

/** Taps close together go as one. */
export const SEND_AFTER_MS = 300;
/** Another try when the editor didn't answer. */
export const RETRY_MS = 5_000;
/** Clocks this close are one: the way there is part of what is measured. */
const CLOCK_SLACK_MS = 5_000;
const NOT_NOW_MAX = 8;

interface Known {
  rev: number;
  /** Undefined: only its key is known, from before a reload. */
  value?: SharedValue;
}

const NOBODY: KitchenLinkView = { with: [] };

/** The event stream's reader (`ShoppingLive`): it asks less knowing these. */
export interface KitchenHearer {
  /** The version an answer had. */
  holds(version: string): void;
  /** A change is on its way, or has been answered. */
  setSending(sending: boolean): void;
}

export class KitchenLink {
  private readonly now: () => number;
  private host: TimerShareHost | undefined;
  private hosted = false;
  private known = new Map<string, Known>();
  private unsent = new Set<string>();
  /** The timers this window had, to see which the person took out. */
  private had = new Map<string, SharedTimer>();
  /** Brought back by the app's session: nobody started them just now, and
   * they may have been stopped elsewhere since. */
  private broughtBack = new Set<string>();
  private doubted = new Set<string>();
  private kitchen: string | undefined;
  private shared = false;
  private met = false;
  private others: OtherKitchen[] = [];
  private joining: string | undefined;
  private leaving = false;
  private applying = false;
  private touchedAt = 0;
  private sending: Promise<boolean> | undefined;
  private again = false;
  private timer: ReturnType<typeof setTimeout> | undefined;
  /** The editor's clock less this one's, by the quickest answer so far. */
  private clock = { ms: 0, trip: Infinity };
  private stopState: (() => void)[] = [];
  private stopDishes: (() => void)[] = [];
  private shown: KitchenLinkView = NOBODY;
  private with: readonly ScreenKind[] = [];
  private readonly listeners = new Set<() => void>();
  private stopped = false;
  private heard: KitchenHearer | undefined;

  constructor(private readonly options: KitchenLinkOptions) {
    this.now = options.now ?? Date.now;
    const kept = this.screen();
    this.shared = kept.shared === true;
    this.kitchen = kept.kitchen;
    for (const key of kept.keys ?? []) this.known.set(key, { rev: 0 });
    for (const key of kept.unsent ?? []) this.unsent.add(key);
    this.touchedAt = Math.max(0, ...this.dishes().map(({ at }) => at));
    const { state } = options;
    this.stopState.push(
      state.subscribe(cookingNow, "", () => this.dishesChanged()),
    );
    this.followDishes();
  }

  /** What is told as it is read and sent; the answer is to stop. */
  tell(heard: KitchenHearer): () => void {
    this.heard = heard;
    return () => {
      if (this.heard === heard) this.heard = undefined;
    };
  }

  stop(): void {
    this.stopped = true;
    clearTimeout(this.timer);
    for (const stop of [...this.stopState, ...this.stopDishes]) stop();
  }

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  readonly view = (): KitchenLinkView => this.shown;

  /** Whether an answer has said what is on the go. */
  get ready(): boolean {
    return this.met;
  }

  /* ---- the timers' host ---- */

  attach(host: TimerShareHost): () => void {
    this.host = host;
    if (!this.hosted) {
      this.hosted = true;
      this.had = this.hostTimers();
      for (const [id, { endsAt = 0, seconds }] of this.had) {
        /* Set since the page opened, or back from before it did. */
        if (endsAt - seconds * 1000 >= (this.options.openedAt ?? this.now())) {
          this.changed(timerEntryKey(id));
        } else this.doubted.add(timerEntryKey(id));
      }
    }
    return () => {
      if (this.host === host) this.host = undefined;
    };
  }

  /** The app's session is about to put these back. */
  restored(ids: readonly string[]): void {
    for (const id of ids) this.broughtBack.add(id);
  }

  /** The host's timers are now what `attach`'s `timers()` says. */
  timersChanged(): void {
    if (!this.host) return;
    const before = this.had;
    this.had = this.hostTimers();
    for (const id of new Set([...before.keys(), ...this.had.keys()])) {
      const timer = this.had.get(id);
      if (sameShared(before.get(id), timer)) continue;
      if (timer && !before.has(id) && this.broughtBack.delete(id)) {
        /* The editor says first whether it still goes. */
        this.doubted.add(timerEntryKey(id));
        this.soon();
        continue;
      }
      this.changed(timerEntryKey(id));
    }
  }

  /* ---- what the person presses ---- */

  /** "Carry on here": what is there is here before this answers. */
  carryOn(): void {
    const offer = this.others.find(({ id }) => id === this.shown.offer?.id);
    if (!offer || !this.mine()) return;
    this.joining = offer.id;
    this.shared = true;
    this.kitchen = offer.id;
    const own = this.localKeys();
    this.known = new Map();
    this.unsent = new Set(
      own.filter((key) => !offer.entries.some((entry) => entry.key === key)),
    );
    for (const { dish } of this.shown.offer!.dishes) {
      this.options.carriesOn?.(dish.slug);
    }
    this.takeIn(offer);
    this.others = this.others.filter(({ id }) => id !== offer.id);
    this.keep();
    this.show();
    void this.visit();
  }

  notNow(): void {
    const { offer } = this.shown;
    if (!offer) return;
    const screen = this.screen();
    this.options.state.set(cookingScreen, "", {
      ...screen,
      notNow: [...(screen.notNow ?? []), offer.id].slice(-NOT_NOW_MAX),
    });
    this.show();
  }

  /** "Cook apart": what is here stays, and goes on alone. */
  apart(): void {
    this.leaving = true;
    void this.visit();
  }

  /* ---- the editor ---- */

  /**
   * Say what changed here and hear what did elsewhere. Answers whether the
   * editor did. `leaving`: the page is going away, so it is sent at once.
   */
  visit({ leaving = false } = {}): Promise<boolean> {
    clearTimeout(this.timer);
    this.timer = undefined;
    if (this.stopped || !this.mine()) return Promise.resolve(false);
    if (this.sending && !leaving) {
      this.again = true;
      return this.sending;
    }
    /* Nothing is changed over what was never read. */
    const first = !this.met && !this.joining && this.shared;
    const changes = first ? [] : this.changes();
    if (leaving && changes.length === 0) return Promise.resolve(false);
    const sent = new Map(
      changes.map(({ key, value }) => [key, value ?? undefined] as const),
    );
    const join = this.joining;
    const leave = this.leaving;
    const asked = this.now();
    if (changes.length > 0) this.heard?.setSending(true);
    const run = this.options
      .send(
        {
          owner: this.options.owner,
          changes: changes.map((change) => ({
            ...change,
            value: change.value && shiftShared(change.value, this.clockMs()),
          })),
          ...(join ? { join } : {}),
          ...(leave ? { leave } : {}),
        },
        { id: this.screen().id, kind: this.options.kind },
        { leaving },
      )
      .catch(() => undefined)
      .then((answer) => {
        if (this.stopped || !this.mine()) return false;
        if (!answer) {
          if (this.unsent.size > 0 || join || leave) this.soon(RETRY_MS);
          return false;
        }
        this.measure(answer.now, asked);
        if (this.joining === join) this.joining = undefined;
        if (leave) this.leaving = false;
        this.take(answer, sent);
        return true;
      })
      .finally(() => {
        if (this.sending === run) this.sending = undefined;
        if (changes.length > 0) this.heard?.setSending(false);
        if (this.again || (this.met && this.unsent.size > 0 && !this.timer)) {
          this.again = false;
          this.soon();
        }
      });
    this.sending = run;
    return run;
  }

  private soon(ms = SEND_AFTER_MS): void {
    if (this.stopped) return;
    clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.visit(), ms);
  }

  private measure(theirs: number, asked: number): void {
    const now = this.now();
    const trip = now - asked;
    if (trip > this.clock.trip) return;
    this.clock = { ms: Math.round(theirs - (asked + now) / 2), trip };
  }

  private clockMs(): number {
    return Math.abs(this.clock.ms) < CLOCK_SLACK_MS ? 0 : this.clock.ms;
  }

  private changes(): CookingChange[] {
    return [...this.unsent].flatMap((key) => {
      const value = this.local(key);
      const known = this.known.get(key);
      if (!value && !known) {
        this.unsent.delete(key);
        return [];
      }
      return [{ key, rev: known?.rev ?? 0, value: value ?? null }];
    });
  }

  private take(
    answer: CookingAnswer,
    sent: ReadonlyMap<string, SharedValue | undefined>,
  ): void {
    const { kitchen } = answer;
    const first = !this.met;
    this.met = true;
    this.others = answer.others;
    if (this.kitchen && !kitchen) {
      /* Finished on another screen, perhaps while this one slept. */
      this.shared = true;
      this.takeIn({ entries: [] }, { sent });
    }
    this.shared = kitchen?.shared ?? false;
    if (this.kitchen !== kitchen?.id) this.known = new Map();
    this.kitchen = kitchen?.id;
    this.takeIn(kitchen ?? { entries: [] }, { sent, first });
    this.with = kitchen?.with ?? [];
    this.keep();
    this.show();
    this.heard?.holds(answer.version);
  }

  /** What the editor has, against what is here. */
  private takeIn(
    { entries }: Pick<SharedKitchen, "entries">,
    {
      sent,
      first = false,
    }: {
      sent?: ReadonlyMap<string, SharedValue | undefined>;
      first?: boolean;
    } = {},
  ): void {
    const theirs = new Map<string, Known & { value: SharedValue }>();
    for (const { key, rev, value } of entries) {
      const read = isDishKey(key)
        ? readSharedDish(value, this.now() + this.clockMs())
        : readSharedTimer(value);
      if (read) {
        theirs.set(key, { rev, value: shiftShared(read, -this.clockMs()) });
      }
    }
    const timers: TimerShareChange[] = [];
    const put = (key: string, value: SharedValue | undefined) => {
      if (isDishKey(key)) {
        this.putDish(entryAbout(key), value as SharedDish | undefined);
      } else {
        timers.push({
          id: entryAbout(key),
          ...(value
            ? { timer: fromSharedTimer(value as SharedTimer, this.now()) }
            : {}),
        });
      }
    };
    for (const key of new Set([
      ...theirs.keys(),
      ...this.known.keys(),
      ...this.localKeys(),
    ])) {
      const there = theirs.get(key);
      const here = this.local(key);
      const before = this.known.get(key);
      let base = before?.value;
      if (sent?.has(key) && sameShared(there?.value, sent.get(key))) {
        base = sent.get(key);
        if (sameShared(here, base)) this.unsent.delete(key);
      }
      if (there) this.known.set(key, there);
      else this.known.delete(key);
      if (sameShared(here, there?.value)) {
        this.unsent.delete(key);
        continue;
      }
      if (this.unsent.has(key)) {
        const merged = mergeShared(base, here, there?.value);
        if (!sameShared(merged, here)) put(key, merged);
        if (sameShared(merged, there?.value)) this.unsent.delete(key);
        continue;
      }
      if (!this.shared) {
        /* Its own: here is right. A timer a reload lost still counts for
           whoever carries on. */
        if (here || (isDishKey(key) && first)) this.unsent.add(key);
        continue;
      }
      if (there) {
        /* One window of the device's rings for another screen's timer. */
        const takes = isDishKey(key) || here || this.options.takesTimers();
        if (takes) put(key, there.value);
      } else if (before) put(key, undefined);
      else if (here) {
        /* Stopped there before this app came back, or never there. */
        if (this.doubted.has(key)) put(key, undefined);
        else this.unsent.add(key);
      }
    }
    this.doubted.clear();
    if (timers.length > 0) {
      /* What comes back as "changed" is what the editor has. */
      this.host?.apply(timers);
    }
  }

  /* ---- what is here ---- */

  private mine(): boolean {
    return this.options.state.person() === this.options.owner;
  }

  private screen(): CookingScreen {
    const { state } = this.options;
    const kept = state.get(cookingScreen);
    if (kept) return kept;
    const made = { id: newId() };
    state.set(cookingScreen, "", made);
    return made;
  }

  /** What a reload needs to know, where it isn't the same already. */
  private keep(): void {
    const { state } = this.options;
    const { id, notNow = [] } = this.screen();
    /* Not in it until the editor says so. */
    const kitchen = this.joining ? undefined : this.kitchen;
    const next: CookingScreen = {
      id,
      ...(kitchen ? { kitchen } : {}),
      ...(kitchen && this.shared ? { shared: true } : {}),
      keys: kitchen ? [...this.known.keys()] : [],
      unsent: [...this.unsent],
      notNow,
    };
    if (JSON.stringify(state.get(cookingScreen)) === JSON.stringify(next)) {
      return;
    }
    state.set(cookingScreen, "", next);
  }

  private dishes(): CookingDish[] {
    return this.options.state.get(cookingNow) ?? [];
  }

  private hostTimers(): Map<string, SharedTimer> {
    return new Map(
      (this.host?.timers() ?? []).map((timer) => [
        timer.id,
        toSharedTimer(timer),
      ]),
    );
  }

  private localKeys(): string[] {
    return [
      ...this.dishes().map(({ slug }) => dishEntryKey(slug)),
      ...[...this.hostTimers().keys()].map(timerEntryKey),
    ];
  }

  private localEntries(): SharedEntry[] {
    return this.localKeys().flatMap((key) => {
      const value = this.local(key);
      return value ? [{ key, rev: 0, value }] : [];
    });
  }

  private local(key: string): SharedValue | undefined {
    if (!isDishKey(key)) return this.hostTimers().get(entryAbout(key));
    const { state } = this.options;
    const dish = this.dishes().find(({ slug }) => slug === entryAbout(key));
    if (!dish) return undefined;
    const progress = state.get(cookProgress, dish.about);
    const scale = state.get(recipeScale, dish.slug);
    const swaps = state.get(swapsToday, dish.slug);
    return {
      dish,
      ...(progress
        ? {
            progress: {
              done: progress.done,
              gathered: progress.gathered,
              ...(progress.step === undefined ? {} : { step: progress.step }),
            },
          }
        : {}),
      ...(scale ? { scale } : {}),
      ...(swaps ? { swaps } : {}),
    };
  }

  private putDish(slug: string, value: SharedDish | undefined): void {
    const { state } = this.options;
    const list = this.dishes();
    const had = list.some((dish) => dish.slug === slug);
    this.applying = true;
    try {
      const next = !value
        ? list.filter((dish) => dish.slug !== slug)
        : had
          ? list.map((dish) => (dish.slug === slug ? value.dish : dish))
          : [...list, value.dish];
      /* The ticks first: what follows the list reads them. */
      if (value) {
        const { about } = value.dish;
        const before = state.get(cookProgress, about);
        const layout = before?.layout;
        const { progress = layout && { done: [], gathered: [] } } = value;
        state.set(
          cookProgress,
          about,
          progress && { ...progress, ...(layout ? { layout } : {}) },
        );
        const none = { done: [], gathered: [] };
        state.set(
          cookClock,
          about,
          clockCarried(
            state.get(cookClock, about),
            before ?? none,
            progress ?? none,
            this.now(),
          ),
        );
        state.set(recipeScale, slug, value.scale);
        state.set(swapsToday, slug, value.swaps);
      }
      state.set(cookingNow, "", next.length > 0 ? next : undefined);
    } finally {
      this.applying = false;
    }
    this.followDishes();
  }

  /** Hear each dish's ticks, scale and swaps. */
  private followDishes(): void {
    for (const stop of this.stopDishes) stop();
    const { state } = this.options;
    this.stopDishes = this.dishes().flatMap(({ slug, about }) => {
      const changed = () => this.changed(dishEntryKey(slug));
      return [
        state.subscribe(cookProgress, about, changed),
        state.subscribe(recipeScale, slug, changed),
        state.subscribe(swapsToday, slug, changed),
      ];
    });
  }

  private dishesChanged(): void {
    if (this.applying) return;
    this.followDishes();
    const here = this.dishes().map(({ slug }) => dishEntryKey(slug));
    for (const key of here) this.changed(key);
    for (const [key, { value }] of this.known) {
      if (!isDishKey(key) || here.includes(key)) continue;
      const at = (value as SharedDish | undefined)?.dish.at ?? 0;
      /* Off the list because its 12 hours are over: over there too, soon. */
      if (this.now() - at < COOKING_MS) this.changed(key);
    }
  }

  /** Something may have been done here: sent, if it isn't what is known. */
  private changed(key: string): void {
    if (this.applying || !this.mine()) return;
    if (sameShared(this.local(key), this.known.get(key)?.value)) {
      if (this.unsent.delete(key)) this.keep();
      return;
    }
    this.touchedAt = this.now();
    if (!this.unsent.has(key)) {
      this.unsent.add(key);
      this.keep();
    }
    this.show();
    if (this.sending) this.again = true;
    else this.soon();
  }

  /** What there is to show now. */
  private show(): void {
    const notNow = this.screen().notNow ?? [];
    const cooking = worthCarryingOn(
      { entries: this.localEntries(), at: this.touchedAt },
      this.now(),
    );
    const other = this.others.find(
      ({ id, at }) =>
        !notNow.includes(id) &&
        /* Something begun here since is what this screen is for now. */
        !(cooking && at - this.clockMs() <= this.touchedAt),
    );
    const offer = other && this.offerOf(other);
    const next = { with: this.with, ...(offer ? { offer } : {}) };
    if (JSON.stringify(next) === JSON.stringify(this.shown)) return;
    this.shown = next;
    for (const listener of [...this.listeners]) listener();
  }

  private offerOf({ id, on, entries }: OtherKitchen): KitchenOffer | undefined {
    const dishes: SharedDish[] = [];
    const timers: SharedTimer[] = [];
    const now = this.now() + this.clockMs();
    for (const { key, value } of entries) {
      if (isDishKey(key)) {
        const dish = readSharedDish(value, now);
        if (dish) dishes.push(dish);
      } else {
        const timer = readSharedTimer(value);
        if (timer) timers.push(shiftShared(timer, -this.clockMs()));
      }
    }
    return dishes.length + timers.length > 0
      ? { id, on, dishes, timers }
      : undefined;
  }
}

/** A dish as another version of the app may have written it. */
function readSharedDish(value: unknown, now: number): SharedDish | undefined {
  const { dish, progress, scale, swaps } = (value ?? {}) as Record<
    string,
    unknown
  >;
  const at = (dish as Partial<CookingDish> | undefined)?.at;
  if (typeof at !== "number" || now - at >= COOKING_MS) return undefined;
  const read = cookingNow.read([dish])?.[0];
  if (!read) return undefined;
  const ticks =
    progress === undefined ? undefined : cookProgress.read(progress);
  const kept = scale === undefined ? undefined : recipeScale.read(scale);
  const today = swaps === undefined ? undefined : swapsToday.read(swaps);
  if (ticks) delete ticks.layout;
  return {
    dish: read,
    ...(ticks ? { progress: ticks } : {}),
    ...(kept ? { scale: kept } : {}),
    ...(today ? { swaps: today } : {}),
  };
}

function newId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(12));
  return [...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}
