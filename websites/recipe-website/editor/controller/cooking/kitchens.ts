/**
 * Carry on cooking on another screen (`docs/cook-another-screen.md`): what each
 * signed-in screen has on the go, so that another of the same person's can go
 * on with it.
 *
 * A **kitchen** is the screens that cook together and the dishes and timers
 * they have, an entry each. A screen that cooks has one of its own; "Carry on
 * here" moves it into the other's, and "Cook apart" gives it a copy to go on
 * with alone. A kitchen with nothing left in it is gone, and its screens are on
 * their own again.
 *
 * Every change names the `rev` it was made over, and one made over an older
 * one is left out: the answer has what is there now, and the screen makes one
 * of the two (`mergeShared`) and sends that.
 *
 * Kept in this editor's settings (`<settings>/cooking/kitchens.json`, mode
 * 600), never the content repository: it is tonight's, and gone after 12
 * hours. Nothing of it reaches the public site.
 */
import { readFile } from "node:fs/promises";
import path from "node:path";
import { getSettingsDirectory } from "@discontent/cms/settings";
import { ulid } from "@discontent/cms/util/ulid";
import {
  COOKING_MS,
  SCREEN_KINDS,
  entryAbout,
  isDishKey,
  readSharedTimer,
  sameShared,
  worthCarryingOn,
  type CookingAnswer,
  type CookingChange,
  type CookingVisit,
  type ScreenKind,
  type SharedKitchen,
  type SharedTimer,
  type SharedValue,
} from "recipe-website-common/util/cookingShare";
import { ValidationError } from "../curation/errors";
import { withPushLock, writePrivateJson } from "../push/store";
import { cookingVersion, noteCooking } from "./watch";

export interface Screen {
  id: string;
  kind: ScreenKind;
  /** The device its alerts go to (`push/store.ts`). */
  push?: string;
  /** Its alarms ring until stopped. */
  keepRinging?: boolean;
}

interface Entry {
  rev: number;
  value: SharedValue;
  at: number;
}

interface Kitchen {
  id: string;
  rev: number;
  shared: boolean;
  /** The one it was parted from: neither is offered to the other. */
  from?: string;
  screens: Screen[];
  /** The screen that last changed something, and when. */
  on: ScreenKind;
  at: number;
  entries: Record<string, Entry>;
}

interface KitchensFile {
  v: 1;
  users: Record<string, Kitchen[]>;
}

/** More than anyone cooks at once. */
const KITCHENS_MAX = 8;
const SCREENS_MAX = 8;
const ENTRIES_MAX = 60;
const CHANGES_MAX = ENTRIES_MAX * 2;
/** One dish's ticks are its steps' and lines' words. */
const VALUE_MAX = 64 * 1024;

/** A timer that was changed, for the other screens' alerts. */
export interface TimerChange {
  timer?: SharedTimer;
  /** What it was, when it is gone or paused now. */
  before?: SharedTimer;
  /** The other screens of the kitchen. */
  screens: Screen[];
  /** The dishes there, for the link an alert has. */
  dishes: { slug: string; query: string }[];
}

export interface VisitResult {
  answer: CookingAnswer;
  timers: TimerChange[];
}

function cookingDirectory(): string {
  return path.join(getSettingsDirectory(), "cooking");
}

async function readKitchens(dir: string): Promise<KitchensFile> {
  try {
    const text = await readFile(
      /*turbopackIgnore: true*/ path.join(dir, "kitchens.json"),
      "utf8",
    );
    const file = JSON.parse(text) as Partial<KitchensFile>;
    if (file.v === 1 && file.users && typeof file.users === "object") {
      return { v: 1, users: file.users };
    }
  } catch {
    /* None yet, or unreadable: tonight starts again. */
  }
  return { v: 1, users: {} };
}

const isEmpty = (kitchen: Kitchen) => Object.keys(kitchen.entries).length === 0;

/** What is left of a person's kitchens: entries count for 12 hours. */
function current(kitchens: readonly Kitchen[], now: number): Kitchen[] {
  return kitchens.flatMap((kitchen) => {
    const entries = Object.fromEntries(
      Object.entries(kitchen.entries).filter(
        ([, { at }]) => now - at < COOKING_MS,
      ),
    );
    return Object.keys(entries).length > 0 ? [{ ...kitchen, entries }] : [];
  });
}

const view = ({ id, shared, entries }: Kitchen): SharedKitchen => ({
  id,
  shared,
  entries: Object.entries(entries).map(([key, { rev, value }]) => ({
    key,
    rev,
    value,
  })),
});

function answerFor(
  kitchens: readonly Kitchen[],
  screen: string,
  now: number,
  version: string,
): CookingAnswer {
  const mine = kitchens.find(({ screens }) =>
    screens.some(({ id }) => id === screen),
  );
  return {
    now,
    version,
    kitchen: mine
      ? {
          ...view(mine),
          with: mine.screens
            .filter(({ id }) => id !== screen)
            .map(({ kind }) => kind),
        }
      : null,
    others: kitchens
      .filter(
        (each) =>
          each !== mine &&
          !(mine && (each.from === mine.id || mine.from === each.id)),
      )
      .map((each) => ({ ...view(each), on: each.on, at: each.at }))
      .filter((each) => worthCarryingOn(each, now))
      .sort((a, b) => b.at - a.at),
  };
}

declare global {
  var __discontentCookingQueue: Promise<unknown> | undefined;
}

/** One at a time: the queue is this process's (two screens answer one change at
 * once, and none of them waits on the file), the lock other processes'. */
function kitchensAlone<T>(dir: string, fn: () => Promise<T>): Promise<T> {
  const run = (global.__discontentCookingQueue ?? Promise.resolve()).then(() =>
    withPushLock(dir, "kitchens", fn),
  );
  global.__discontentCookingQueue = run.catch(() => undefined);
  return run;
}

/** One look, or one change, by a screen of `user`'s. */
export async function visitKitchens(
  user: string,
  visit: Omit<CookingVisit, "owner" | "screen">,
  screen: Screen,
  { dir = cookingDirectory(), now = Date.now() } = {},
): Promise<VisitResult> {
  return kitchensAlone(dir, async () => {
    const file = await readKitchens(dir);
    const stored = Object.hasOwn(file.users, user) ? file.users[user] : [];
    let kitchens = current(stored, now);
    const here = () =>
      kitchens.find(({ screens }) =>
        screens.some(({ id }) => id === screen.id),
      );
    let changed = false;
    const timers: TimerChange[] = [];

    const known = here()?.screens.find(({ id }) => id === screen.id);
    if (known && JSON.stringify(known) !== JSON.stringify(screen)) {
      for (const key of Object.keys(known)) {
        delete (known as Partial<Screen>)[key as keyof Screen];
      }
      Object.assign(known, screen);
      changed = true;
    }

    const goes = (kitchen: Kitchen) => {
      kitchen.screens = kitchen.screens.filter(({ id }) => id !== screen.id);
      if (kitchen.screens.length === 0) {
        kitchens = kitchens.filter((each) => each !== kitchen);
      }
    };

    const own = (): Kitchen => ({
      id: ulid(),
      rev: 0,
      shared: false,
      screens: [screen],
      on: screen.kind,
      at: now,
      entries: {},
    });

    if (visit.join !== undefined) {
      const target = kitchens.find(({ id }) => id === visit.join);
      const mine = here();
      if (target && target !== mine && target.screens.length < SCREENS_MAX) {
        if (mine) goes(mine);
        target.screens.push(screen);
        target.shared = true;
        changed = true;
      }
    } else if (visit.leave) {
      const mine = here();
      if (mine && mine.screens.length > 1) {
        goes(mine);
        kitchens.push({
          ...own(),
          rev: mine.rev,
          from: mine.id,
          entries: { ...mine.entries },
        });
        changed = true;
      }
    }

    if (visit.changes.some(({ value }) => value !== null) && !here()) {
      kitchens = [
        ...[...kitchens].sort((a, b) => b.at - a.at).slice(0, KITCHENS_MAX - 1),
        own(),
      ];
    }
    const kitchen = here();
    if (kitchen) {
      for (const { key, rev, value } of visit.changes) {
        const entry = Object.hasOwn(kitchen.entries, key)
          ? kitchen.entries[key]
          : undefined;
        if ((entry?.rev ?? 0) !== rev) continue;
        if (value === null) {
          if (!entry) continue;
          delete kitchen.entries[key];
        } else {
          if (!entry && Object.keys(kitchen.entries).length >= ENTRIES_MAX) {
            continue;
          }
          if (entry && sameShared(entry.value, value)) {
            entry.at = now;
            changed = true;
            continue;
          }
          kitchen.entries[key] = { rev: kitchen.rev + 1, value, at: now };
        }
        kitchen.rev += 1;
        kitchen.on = screen.kind;
        kitchen.at = now;
        changed = true;
        const others = kitchen.screens.filter(({ id }) => id !== screen.id);
        if (others.length > 0 && !isDishKey(key)) {
          timers.push({
            ...(value ? { timer: value as SharedTimer } : {}),
            ...(entry ? { before: entry.value as SharedTimer } : {}),
            screens: others,
            dishes: Object.values(kitchen.entries).flatMap(({ value: each }) =>
              "dish" in each
                ? [{ slug: each.dish.slug, query: each.dish.query }]
                : [],
            ),
          });
        }
      }
      if (isEmpty(kitchen)) {
        kitchens = kitchens.filter((each) => each !== kitchen);
      }
    }

    if (changed) {
      const users = { ...file.users, [user]: kitchens };
      if (kitchens.length === 0) delete users[user];
      await writePrivateJson(path.join(dir, "kitchens.json"), {
        v: 1,
        users,
      } satisfies KitchensFile);
      noteCooking(user);
    }
    return {
      answer: answerFor(kitchens, screen.id, now, cookingVersion(user)),
      timers,
    };
  });
}

/**
 * A timer answered on its notification, with the page perhaps closed: stopped
 * (`gone`), or going on until `endsAt`. The same for the screens cooking with
 * the device it was answered on.
 */
export async function timerAnswered(
  user: string,
  device: string,
  id: string,
  answer: { run: string; endsAt?: number },
  { dir = cookingDirectory(), now = Date.now() } = {},
): Promise<TimerChange[]> {
  const file = await readKitchens(dir);
  const stored = Object.hasOwn(file.users, user) ? file.users[user] : [];
  const kitchen = current(stored, now).find(({ screens }) =>
    screens.some(({ push }) => push === device),
  );
  const screen = kitchen?.screens.find(({ push }) => push === device);
  const key = `timer:${id}`;
  const entry =
    kitchen && Object.hasOwn(kitchen.entries, key)
      ? kitchen.entries[key]
      : undefined;
  if (!screen || !entry) return [];
  const timer = entry.value as SharedTimer;
  /* Another run than the one answered: it was started again since. */
  if (!sameShared(timer, { ...timer, endsAt: Number(answer.run) })) return [];
  const { timers } = await visitKitchens(
    user,
    {
      changes: [
        {
          key,
          rev: entry.rev,
          value:
            answer.endsAt === undefined
              ? null
              : { ...timer, endsAt: answer.endsAt },
        },
      ],
    },
    screen,
    { dir, now },
  );
  return timers;
}

const SCREEN_ID = /^[\w-]{8,64}$/;
const KEY = /^(?:dish|timer):\S{1,300}$/;

function parseChange(value: unknown): CookingChange | undefined {
  if (!value || typeof value !== "object") return undefined;
  const { key, rev, value: next } = value as Partial<CookingChange>;
  if (
    typeof key !== "string" ||
    !KEY.test(key) ||
    !Number.isInteger(rev) ||
    rev! < 0
  ) {
    return undefined;
  }
  if (next === null) return { key, rev: rev!, value: null };
  if (JSON.stringify(next ?? null).length > VALUE_MAX) return undefined;
  if (!isDishKey(key)) {
    const timer = readSharedTimer(next);
    return timer && timer.id === entryAbout(key)
      ? { key, rev: rev!, value: timer }
      : undefined;
  }
  /* The rest of a dish is read, and refused, by the screen that takes it. */
  const dish = (next as { dish?: Record<string, unknown> })?.dish;
  return dish?.slug === entryAbout(key) &&
    typeof dish.query === "string" &&
    typeof dish.started === "boolean"
    ? { key, rev: rev!, value: next as SharedValue }
    : undefined;
}

/** A visit as a page sends it, checked. A change that can't be read is refused
 * with the rest: the page would send it for ever. */
export function parseVisit(body: unknown): CookingVisit {
  const { owner, screen, changes, join, leave } = (body ??
    {}) as Partial<CookingVisit>;
  if (
    typeof owner !== "string" ||
    typeof screen?.id !== "string" ||
    !SCREEN_ID.test(screen.id) ||
    !SCREEN_KINDS.includes(screen.kind) ||
    !Array.isArray(changes) ||
    changes.length > CHANGES_MAX
  ) {
    throw new ValidationError(
      `owner, screen {id, kind: ${SCREEN_KINDS.join(" | ")}} and changes (up to ${CHANGES_MAX}) are required`,
    );
  }
  const read = changes.map(parseChange);
  if (read.includes(undefined)) {
    throw new ValidationError("Each change is {key, rev, value}");
  }
  return {
    owner,
    screen: {
      id: screen.id,
      kind: screen.kind,
      ...(typeof screen.endpoint === "string" && screen.endpoint.length <= 2048
        ? { endpoint: screen.endpoint }
        : {}),
      ...(screen.keepRinging === true ? { keepRinging: true } : {}),
    },
    changes: read as CookingChange[],
    ...(typeof join === "string" ? { join } : {}),
    ...(leave === true ? { leave } : {}),
  };
}
