// Two of a person's screens and one editor (`docs/cook-another-screen.md`): the
// real store of `/api/cooking`, and a `KitchenLink` with its own stored state
// and timers for each screen.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  createAppState,
  type AppState,
} from "recipe-website-common/state/appState";
import {
  cookClock,
  cookingNow,
  cookingScreen,
  cookProgress,
  recipeScale,
  type CookingDish,
} from "recipe-website-common/state/kinds";
import { clockMinutes } from "recipe-website-common/components/View/Ticks/cookClock";
import {
  KitchenLink,
  type TimerShareHost,
} from "recipe-website-common/util/kitchenLink";
import {
  finishDue,
  extendTimer,
  pauseTimer,
  removeTimer,
  sharedTimers,
  startTimer,
  type KitchenTimer,
} from "recipe-website-common/util/kitchenTimers";
import type { ScreenKind } from "recipe-website-common/util/cookingShare";
import {
  parseVisit,
  timerAnswered,
  visitKitchens,
  type TimerChange,
} from "../websites/recipe-website/editor/controller/cooking/kitchens";

const COOK = "cook@example.com";
const OWNER = "0123456789abcdef";
const T0 = Date.UTC(2026, 11, 25, 17, 0, 0);
const PAGE = "/recipe/lemon-tart";
const CRUST = `${PAGE}#step-1-0`;

let dir: string;
let screens: Screen[];
/** The other screens' alerts the editor was to move. */
let alerts: TimerChange[];

class FakeStorage {
  private kept = new Map<string, string>();
  get length() {
    return this.kept.size;
  }
  getItem = (key: string) => this.kept.get(key) ?? null;
  setItem = (key: string, value: string) => {
    this.kept.set(key, value);
    (this as Record<string, unknown>)[key] = value;
  };
  removeItem = (key: string) => {
    this.kept.delete(key);
    delete (this as Record<string, unknown>)[key];
  };
  key = () => null;
  clear = () => this.kept.clear();
}

/** One screen: its storage outlives the page, its timers don't. */
class Screen {
  readonly storage = new FakeStorage() as unknown as Storage;
  state!: AppState;
  link!: KitchenLink;
  timers: readonly KitchenTimer[] = [];
  online = true;
  takes = true;
  /** How far its clock is off. */
  clock = 0;

  constructor(readonly kind: ScreenKind) {
    screens.push(this);
    this.open();
  }

  now = () => Date.now() + this.clock;

  open(kept: readonly KitchenTimer[] = []) {
    this.link?.stop();
    this.state = createAppState(this.storage);
    this.state.belongTo(OWNER);
    this.timers = [];
    this.link = new KitchenLink({
      state: this.state,
      owner: OWNER,
      kind: this.kind,
      now: this.now,
      openedAt: this.now(),
      takesTimers: () => this.takes,
      send: async (visit, screen) => {
        if (!this.online) return undefined;
        const parsed = parseVisit(
          JSON.parse(JSON.stringify({ ...visit, screen })),
        );
        const { answer, timers } = await visitKitchens(
          COOK,
          parsed,
          { ...screen, push: `push-${this.kind}` },
          { dir, now: Date.now() },
        );
        alerts.push(...timers);
        return JSON.parse(JSON.stringify(answer));
      },
    });
    const host: TimerShareHost = {
      timers: () => this.timers,
      apply: (changes) => this.set(sharedTimers(this.timers, changes)),
    };
    this.timers = kept;
    this.link.attach(host);
  }

  set(next: readonly KitchenTimer[]) {
    this.timers = next;
    this.link.timersChanged();
  }

  cook(over: Partial<CookingDish> = {}) {
    const list = this.state.get(cookingNow) ?? [];
    const dish: CookingDish = {
      slug: "lemon-tart",
      name: "Lemon Tart",
      about: "lemon-tart",
      query: "",
      step: 0,
      of: 6,
      started: false,
      at: this.now(),
      ...over,
    };
    this.state.set(cookingNow, "", [
      ...list.filter(({ slug }) => slug !== dish.slug),
      dish,
    ]);
  }

  tick(...done: string[]) {
    const kept = this.state.get(cookProgress, "lemon-tart");
    const ticks = [...(kept?.done ?? []), ...done];
    this.state.set(cookProgress, "lemon-tart", {
      ...kept,
      done: ticks,
      gathered: kept?.gathered ?? [],
      step: ticks.length,
    });
    this.cook({ step: ticks.length, started: true });
  }

  start(id = CRUST, seconds = 600) {
    this.set(
      startTimer(
        this.timers,
        {
          id,
          label: "Step 1 · 10 minutes",
          text: "10 minutes",
          seconds,
          recipe: "Lemon Tart",
          page: PAGE,
        },
        this.now(),
      ),
    );
  }

  get done() {
    return this.state.get(cookProgress, "lemon-tart")?.done ?? [];
  }
  get slugs() {
    return (this.state.get(cookingNow) ?? []).map(({ slug }) => slug);
  }
}

/** Real files are written: real waits, until nothing is sent any more. */
async function settle() {
  for (let round = 0; round < 6; round++) {
    await vi.advanceTimersByTimeAsync(400);
    for (const { link } of screens) await link.visit();
  }
}

/** Cooking on a phone, carried on on a tablet. */
async function together() {
  const phone = new Screen("phone");
  const tablet = new Screen("tablet");
  phone.tick("Bake the crust.", "Zest the lemons.");
  phone.state.set(recipeScale, "lemon-tart", { input: "2", over: null });
  phone.start();
  await settle();
  tablet.link.carryOn();
  await settle();
  return { phone, tablet };
}

beforeEach(() => {
  vi.useFakeTimers({ now: T0, toFake: ["Date", "setTimeout", "clearTimeout"] });
  dir = mkdtempSync(path.join(tmpdir(), "cooking-"));
  screens = [];
  alerts = [];
});
afterEach(() => {
  for (const { link } of screens) link.stop();
  vi.useRealTimers();
  rmSync(dir, { recursive: true, force: true });
});

describe("what another screen is offered", () => {
  it("is nothing until a dish is begun, then the dish, its scale and its timer", async () => {
    const phone = new Screen("phone");
    const tablet = new Screen("tablet");
    phone.cook();
    await settle();
    expect(tablet.link.view().offer).toBeUndefined();

    phone.tick("Bake the crust.");
    phone.state.set(recipeScale, "lemon-tart", { input: "2", over: null });
    phone.start();
    await settle();
    const { offer } = tablet.link.view();
    expect(offer).toMatchObject({
      on: "phone",
      dishes: [
        { dish: { name: "Lemon Tart", step: 1 }, scale: { input: "2" } },
      ],
      timers: [{ id: CRUST }],
    });
    /* Only offered: nothing here has changed, nor does the phone see one. */
    expect(tablet.slugs).toEqual([]);
    expect(tablet.timers).toEqual([]);
    expect(phone.link.view()).toEqual({ with: [] });
  });

  it("goes with Not now, and stays gone over a reload", async () => {
    const phone = new Screen("phone");
    const tablet = new Screen("tablet");
    phone.tick("Bake the crust.");
    await settle();
    tablet.link.notNow();
    expect(tablet.link.view().offer).toBeUndefined();
    phone.tick("Zest the lemons.");
    tablet.open();
    await settle();
    expect(tablet.link.view().offer).toBeUndefined();
  });

  it("isn't put over what is being cooked here since", async () => {
    const phone = new Screen("phone");
    const tablet = new Screen("tablet");
    phone.tick("Bake the crust.");
    await settle();
    vi.setSystemTime(Date.now() + 60_000);
    tablet.cook({
      slug: "gravy",
      name: "Gravy",
      about: "gravy",
      started: true,
      step: 1,
    });
    await settle();
    expect(tablet.link.view().offer).toBeUndefined();
    expect(phone.link.view().offer).toMatchObject({ on: "tablet" });
  });
});

describe("Carry on here", () => {
  it("has the step, ticks, scale and timer before the editor answers", async () => {
    const phone = new Screen("phone");
    const tablet = new Screen("tablet");
    phone.tick("Bake the crust.");
    phone.state.set(recipeScale, "lemon-tart", { input: "2", over: null });
    phone.start();
    await settle();
    tablet.link.carryOn();
    expect(tablet.done).toEqual(["Bake the crust."]);
    expect(tablet.state.get(cookProgress, "lemon-tart")?.step).toBe(1);
    expect(tablet.state.get(recipeScale, "lemon-tart")?.input).toBe("2");
    expect(tablet.timers).toMatchObject([
      { id: CRUST, status: "running", endsAt: phone.timers[0].endsAt },
    ]);
    await settle();
    expect(tablet.link.view()).toEqual({ with: ["phone"] });
    expect(phone.link.view()).toEqual({ with: ["tablet"] });
  });

  it("brings what was already cooking here along", async () => {
    const phone = new Screen("phone");
    const tablet = new Screen("tablet");
    tablet.cook({ slug: "gravy", name: "Gravy", about: "gravy" });
    await settle();
    phone.tick("Bake the crust.");
    await settle();
    tablet.link.carryOn();
    await settle();
    expect(tablet.slugs.sort()).toEqual(["gravy", "lemon-tart"]);
    expect(phone.slugs.sort()).toEqual(["gravy", "lemon-tart"]);
  });
});

describe("cooking together", () => {
  it("each has what the other ticks, both ways, and keeps its own layout", async () => {
    const { phone, tablet } = await together();
    tablet.state.set(cookProgress, "lemon-tart", {
      ...tablet.state.get(cookProgress, "lemon-tart")!,
      layout: "list",
    });
    tablet.tick("Whisk the eggs.");
    await settle();
    expect(phone.done).toHaveLength(3);
    expect(phone.state.get(cookProgress, "lemon-tart")?.layout).toBeUndefined();
    phone.tick("Fill it.");
    await settle();
    expect(tablet.done).toHaveLength(4);
    expect(tablet.state.get(cookProgress, "lemon-tart")?.layout).toBe("list");
  });

  it("only the screen it was begun on says how long it took, all of it", async () => {
    const phone = new Screen("phone");
    const tablet = new Screen("tablet");
    phone.tick("Bake the crust.", "Zest the lemons.");
    phone.state.set(cookClock, "lemon-tart", { ticks: [T0, T0 + 1] });
    await settle();
    await vi.advanceTimersByTimeAsync(40 * 60_000);
    tablet.link.carryOn();
    await settle();
    await vi.advanceTimersByTimeAsync(20 * 60_000);
    await settle();
    tablet.tick("Whisk the eggs.");
    await settle();
    const took = ({ state }: Screen) =>
      clockMinutes(state.get(cookClock, "lemon-tart"), 3, { steps: 4 });
    expect(phone.done).toHaveLength(3);
    expect(took(phone)).toBe(60);
    expect(tablet.state.get(cookClock, "lemon-tart")?.partial).toBe(true);
    expect(took(tablet)).toBeUndefined();
  });

  it("two ticks at one moment both stand", async () => {
    const { phone, tablet } = await together();
    phone.tick("Whisk the eggs.");
    tablet.tick("Fill it.");
    await settle();
    expect([...phone.done].sort()).toEqual([...tablet.done].sort());
    expect(phone.done).toHaveLength(4);
  });

  it("quick ticks are never put back by the other screen's look at them", async () => {
    const { phone, tablet } = await together();
    for (const step of ["3", "4", "5"]) {
      phone.tick(step);
      await phone.link.visit();
      await tablet.link.visit();
      /* The tablet's open cook view says where it is, as it draws. */
      tablet.cook({ step: tablet.done.length, started: true });
    }
    await settle();
    expect(phone.done).toHaveLength(5);
    expect(tablet.done).toHaveLength(5);
  });

  it("a timer stopped, paused or given more on one is so on the other", async () => {
    const { phone, tablet } = await together();
    phone.set(pauseTimer(phone.timers, CRUST, phone.now()));
    await settle();
    expect(tablet.timers).toMatchObject([{ id: CRUST, status: "paused" }]);
    tablet.set(extendTimer(tablet.timers, CRUST, 60_000, tablet.now()));
    await settle();
    expect(phone.timers[0].remainingMs).toBe(tablet.timers[0].remainingMs);
    tablet.set(removeTimer(tablet.timers, CRUST));
    await settle();
    expect(phone.timers).toEqual([]);
  });

  it("one Stop quiets a timer that rings on both", async () => {
    const { phone, tablet } = await together();
    vi.setSystemTime(Date.now() + 601_000);
    for (const each of [phone, tablet]) {
      each.set(finishDue(each.timers, each.now(), true).timers);
    }
    await settle();
    expect(phone.timers).toMatchObject([{ ringing: true }]);
    expect(tablet.timers).toMatchObject([{ ringing: true }]);
    tablet.set(removeTimer(tablet.timers, CRUST));
    await settle();
    expect(phone.timers).toEqual([]);
  });

  it("a timer started on one starts on the other, in one of its windows", async () => {
    const { phone, tablet } = await together();
    phone.takes = false;
    tablet.start(`${PAGE}#step-3-0`, 60);
    await settle();
    expect(phone.timers).toHaveLength(1);
    phone.takes = true;
    await settle();
    expect(phone.timers).toHaveLength(2);
  });

  it("the other screens' alerts are to follow", async () => {
    const { tablet } = await together();
    alerts = [];
    tablet.set(removeTimer(tablet.timers, CRUST));
    await settle();
    expect(alerts).toMatchObject([
      { before: { id: CRUST }, screens: [{ push: "push-phone" }] },
    ]);
    expect(alerts[0].timer).toBeUndefined();
  });

  it("a dish finished on one is off both, and each is on its own again", async () => {
    const { phone, tablet } = await together();
    tablet.set([]);
    tablet.state.set(cookingNow, "", undefined);
    await settle();
    expect(phone.slugs).toEqual([]);
    expect(phone.link.view()).toEqual({ with: [] });
    phone.cook({ started: true });
    await settle();
    expect(tablet.slugs).toEqual([]);
    expect(tablet.link.view().offer).toMatchObject({ on: "phone" });
  });

  it("Cook apart leaves both with what they had, and neither offers it back", async () => {
    const { phone, tablet } = await together();
    tablet.link.apart();
    await settle();
    tablet.tick("Whisk the eggs.");
    await settle();
    expect(tablet.done).toHaveLength(3);
    expect(phone.done).toHaveLength(2);
    expect(phone.timers).toHaveLength(1);
    expect(tablet.timers).toHaveLength(1);
    expect(phone.link.view()).toEqual({ with: [] });
    expect(tablet.link.view()).toEqual({ with: [] });
  });

  it("clocks that differ end a timer at the same moment", async () => {
    const phone = new Screen("phone");
    const tablet = new Screen("tablet");
    tablet.clock = 90_000;
    tablet.open();
    phone.tick("Bake the crust.");
    phone.start();
    await settle();
    tablet.link.carryOn();
    await settle();
    expect(tablet.timers[0].endsAt! - tablet.clock).toBe(
      phone.timers[0].endsAt,
    );
  });
});

describe("a screen that was away", () => {
  it("sends what was done out of reach, over a reload too", async () => {
    const { phone, tablet } = await together();
    phone.online = false;
    phone.tick("Whisk the eggs.");
    await settle();
    phone.open(phone.timers);
    phone.online = true;
    tablet.tick("Fill it.");
    await settle();
    expect(tablet.done).toHaveLength(4);
    expect(phone.done).toHaveLength(4);
  });

  it("doesn't bring back a timer or a dish that ended meanwhile", async () => {
    const { phone, tablet } = await together();
    const kept = phone.timers;
    phone.online = false;
    phone.link.stop();
    vi.setSystemTime(Date.now() + 1_000);
    tablet.set([]);
    tablet.state.set(cookingNow, "", undefined);
    await settle();
    phone.online = true;
    phone.open(kept);
    expect(phone.slugs).toEqual(["lemon-tart"]);
    await settle();
    expect(phone.slugs).toEqual([]);
    expect(phone.timers).toEqual([]);
    expect(tablet.timers).toEqual([]);
    expect(tablet.link.view().offer).toBeUndefined();
  });

  it("learns that its cooking was carried on while it was closed", async () => {
    const phone = new Screen("phone");
    const tablet = new Screen("tablet");
    phone.tick("Bake the crust.");
    await settle();
    phone.link.stop();
    phone.online = false;
    tablet.link.carryOn();
    await settle();
    tablet.tick("Zest the lemons.", "Whisk the eggs.");
    await settle();
    phone.online = true;
    phone.open();
    await settle();
    expect(phone.done).toHaveLength(3);
    expect(tablet.done).toHaveLength(3);
  });

  it("signing out takes nothing off the other screen", async () => {
    const { phone, tablet } = await together();
    phone.state.signedOut();
    await settle();
    expect(phone.done).toEqual([]);
    expect(tablet.done).toHaveLength(2);
    expect(tablet.slugs).toEqual(["lemon-tart"]);
  });

  it("a reload that loses its timers takes none off the other", async () => {
    const { phone, tablet } = await together();
    phone.open([]);
    await settle();
    expect(tablet.timers).toHaveLength(1);
    expect(phone.timers).toHaveLength(1);
  });
});

describe("the editor's store", () => {
  it("another person's cooking is neither seen nor joined", async () => {
    const phone = new Screen("phone");
    phone.tick("Bake the crust.");
    await settle();
    const id = phone.state.get(cookingScreen)!.kitchen!;
    const { answer } = await visitKitchens(
      "other@example.com",
      { changes: [], join: id },
      { id: "someone-else", kind: "phone" },
      { dir },
    );
    expect(answer).toMatchObject({ kitchen: null, others: [] });
  });

  it("a timer stopped on its notification is off the other screens", async () => {
    const { phone, tablet } = await together();
    const run = String(phone.timers[0].endsAt);
    const later = String(phone.timers[0].endsAt! + 60_000);
    const answer = (run: string, endsAt?: number) =>
      timerAnswered(
        COOK,
        "push-phone",
        CRUST,
        { run, ...(endsAt ? { endsAt } : {}) },
        { dir, now: Date.now() },
      );
    expect(await answer(later)).toEqual([]);
    const more = phone.timers[0].endsAt! + 300_000;
    expect(await answer(run, more)).toMatchObject([
      { timer: { endsAt: more }, screens: [{ push: "push-tablet" }] },
    ]);
    await settle();
    expect(tablet.timers[0].endsAt).toBe(more);
    await answer(String(more));
    await settle();
    expect(tablet.timers).toEqual([]);
    expect(phone.timers).toEqual([]);
  });

  it("refuses what isn't cooking", () => {
    const visit = (change: unknown) => () =>
      parseVisit({
        owner: OWNER,
        screen: { id: "abcdefgh", kind: "phone" },
        changes: [change],
      });
    expect(visit({ key: "dish:a", rev: 0, value: { dish: {} } })).toThrow();
    expect(visit({ key: "note:a", rev: 0, value: null })).toThrow();
    expect(
      visit({
        key: `timer:${CRUST}`,
        rev: 0,
        value: {
          id: CRUST,
          label: "x",
          text: "x",
          seconds: 1,
          endsAt: 1,
          page: "//elsewhere.example",
        },
      }),
    ).toThrow();
  });

  it("is gone after twelve hours", async () => {
    const phone = new Screen("phone");
    phone.tick("Bake the crust.");
    await settle();
    const { answer } = await visitKitchens(
      COOK,
      { changes: [] },
      { id: "another-one", kind: "tablet" },
      { dir, now: Date.now() + 13 * 60 * 60_000 },
    );
    expect(answer.others).toEqual([]);
  });
});
