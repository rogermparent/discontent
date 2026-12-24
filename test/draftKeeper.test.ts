import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  createAppState,
  type AppState,
} from "recipe-website-common/state/appState";
import {
  createDraftKeeper,
  savesDraft,
  type DraftForm,
} from "recipe-website-common/state/draftKeeper";
import { draft, DRAFT_MS } from "recipe-website-common/state/kinds";

/*
 * 70d: a form's draft, without the form (`common/state/draftKeeper.ts`): when
 * it is written, which one comes back, and what two windows, another person
 * and a full device do to it.
 */

type Held = { text: string };

const NOON = new Date("2026-12-24T12:00:00").getTime();

/** A window: its own document's store over the one storage. */
const openWindow = (person: string | null = "roger") => {
  const store = createAppState(localStorage);
  if (person) store.belongTo(person);
  return store;
};

const stops: (() => void)[] = [];

/** A form for one text, as a page would open it. */
function openForm(
  store: AppState,
  item: string,
  {
    says = "",
    over = null,
    ...form
  }: { says?: string; over?: string | null } & Partial<DraftForm<Held>> = {},
) {
  const page = { text: says, files: [] as string[], remembered: "" };
  const keeper = createDraftKeeper<Held>(() => store);
  keeper.follow({
    item,
    auto: true,
    read: () => ({
      held: { text: page.text },
      title: page.text,
      over,
      files: page.files,
      pristine: page.text === says && page.files.length === 0,
    }),
    restore: (found) => {
      page.text = found ? found.held.text : says;
    },
    memory: {
      read: () => page.remembered || undefined,
      write: (about) => {
        page.remembered = about ?? "";
      },
    },
    ...form,
  });
  const stop = keeper.start();
  stops.push(stop);
  return {
    keeper,
    page,
    /** The person types; heard before the form changes. */
    type(text: string) {
      document.dispatchEvent(new Event("input"));
      page.text = text;
    },
    wait: () => vi.advanceTimersByTime(500),
    leave() {
      stops.splice(stops.indexOf(stop), 1);
      stop();
    },
  };
}

const kept = (store: AppState) =>
  store.all(draft).map(({ value }) => (value.held as Held).text);

beforeEach(() => {
  vi.useFakeTimers({ now: NOON });
  localStorage.clear();
});
afterEach(() => {
  stops.splice(0).forEach((stop) => stop());
  vi.useRealTimers();
});

describe("a form's draft", () => {
  it("is written as it is typed, and comes back when the form opens again", () => {
    const first = openForm(openWindow(), "recipe/pie", { says: "Pie" });
    first.type("Pie with le");
    first.wait();
    expect(kept(openWindow())).toEqual(["Pie with le"]);
    /* Not written yet when the page goes: leaving writes it. */
    first.type("Pie with leeks");
    first.leave();

    vi.setSystemTime(NOON + 60_000);
    const store = openWindow();
    const again = openForm(store, "recipe/pie", { says: "Pie" });
    expect(again.page.text).toBe("Pie with leeks");
    expect(again.keeper.getSnapshot().brought).toEqual({
      at: NOON + 500,
      files: [],
    });
    expect(kept(store)).toEqual(["Pie with leeks"]);
    expect(openForm(store, "recipe/soup").page.text).toBe("");
  });

  it("says when it was typed, not when it was last looked at", () => {
    const first = openForm(openWindow(), "recipe/pie");
    first.type("Pie");
    first.leave();
    vi.setSystemTime(NOON + 3_600_000);
    const again = openForm(openWindow(), "recipe/pie");
    document.dispatchEvent(new Event("click"));
    again.leave();
    const third = openForm(openWindow(), "recipe/pie");
    expect(third.keeper.getSnapshot().brought?.at).toBe(NOON);
  });

  it("is not made by looking, by the form's own doing, or by typing taken back", () => {
    const store = openWindow();
    const form = openForm(store, "recipe/pie", { says: "Pie" });
    /* Nobody has touched it: an editor tidied its own text. */
    form.page.text = "Pie\n";
    form.keeper.touch();
    form.wait();
    document.dispatchEvent(new Event("click"));
    form.wait();
    expect(kept(store)).toEqual([]);
    form.type("Pies");
    form.wait();
    expect(kept(store)).toEqual(["Pies"]);
    form.type("Pie");
    form.wait();
    expect(kept(store)).toEqual([]);
  });

  it("goes after seven days", () => {
    const form = openForm(openWindow(), "recipe/pie");
    form.type("Pie");
    form.leave();
    vi.setSystemTime(NOON + DRAFT_MS + 1_000);
    expect(openForm(openWindow(), "recipe/pie").page.text).toBe("");
  });

  it("names a picked file, which isn't kept", () => {
    const store = openWindow();
    const form = openForm(store, "recipe/pie");
    form.type("Pie");
    form.page.files = ["pie.jpg"];
    form.wait();
    expect(form.keeper.getSnapshot().files).toEqual(["pie.jpg"]);
    form.leave();
    const again = openForm(store, "recipe/pie");
    expect(again.keeper.getSnapshot()).toMatchObject({
      brought: { files: ["pie.jpg"] },
      files: [],
    });
  });

  it("is found under a name the item had before", () => {
    const store = openWindow();
    const form = openForm(store, "recipe/pie");
    form.type("Leek pie");
    form.leave();
    const renamed = openForm(store, "recipe/leek-pie", {
      also: ["recipe/pie"],
    });
    expect(renamed.page.text).toBe("Leek pie");
    renamed.type("Leek pie, twice");
    renamed.leave();
    expect(store.all(draft)[0].about).toMatch(/^recipe\/leek-pie~/);
    expect(store.all(draft)).toHaveLength(1);
  });

  it("waits for a word when the item changed and the form can't join them", () => {
    const store = openWindow();
    const form = openForm(store, "page/about", { says: "Us", over: "1" });
    form.type("Us two");
    form.leave();
    const newer = openForm(store, "page/about", {
      says: "Us all",
      over: "2",
      outdated: (found) => found.over !== "2",
    });
    expect(newer.page.text).toBe("Us all");
    const { waiting, others } = newer.keeper.getSnapshot();
    expect(waiting).toMatchObject({ title: "Us two" });
    expect(others).toEqual([]);
    newer.keeper.open(waiting!.about);
    expect(newer.page.text).toBe("Us two");
    expect(newer.keeper.getSnapshot().waiting).toBeNull();
  });
});

describe("thrown away, or saved", () => {
  it("goes with Discard, and Undo has it back", () => {
    const store = openWindow();
    const form = openForm(store, "recipe/pie", { says: "Pie" });
    form.type("Pies");
    form.leave();
    const again = openForm(store, "recipe/pie", { says: "Pie" });
    again.keeper.discard();
    expect(again.page.text).toBe("Pie");
    expect(kept(store)).toEqual([]);
    expect(again.keeper.getSnapshot()).toMatchObject({
      brought: null,
      discarded: true,
    });
    again.keeper.undo();
    expect(again.page.text).toBe("Pies");
    expect(kept(store)).toEqual(["Pies"]);
    expect(again.keeper.getSnapshot().discarded).toBe(false);
  });

  it("goes with a save that went through, and leaving doesn't write it again", async () => {
    const store = openWindow();
    const form = openForm(store, "recipe/pie");
    const { finish } = form.keeper;
    const sent = Object.assign(new Error("NEXT_REDIRECT"), {
      digest: "NEXT_REDIRECT;push;/recipe/pie;303;",
    });
    form.type("Pie");
    const refused = savesDraft(async () => ({ message: "No name" }), finish);
    expect(await refused({ message: "" }, new FormData())).toEqual({
      message: "No name",
    });
    const offline = savesDraft(async (): Promise<null> => {
      throw new TypeError("Failed to fetch");
    }, finish);
    await expect(offline(null, new FormData())).rejects.toThrow("fetch");
    form.wait();
    expect(kept(store)).toEqual(["Pie"]);

    const saved = savesDraft(async (): Promise<null> => {
      throw sent;
    }, finish);
    await expect(saved(null, new FormData())).rejects.toBe(sent);
    form.leave();
    expect(kept(store)).toEqual([]);
  });
});

describe("more than one", () => {
  it("two windows on one recipe never write over each other", () => {
    const [here, there] = [openWindow(), openWindow()];
    const first = openForm(here, "recipe/pie");
    first.type("Pie with leeks");
    first.wait();
    /* The second window goes on from there. */
    const second = openForm(there, "recipe/pie");
    expect(second.page.text).toBe("Pie with leeks");
    second.type("Pie with cheese");
    second.wait();
    first.type("Pie with leeks and ham");
    first.wait();
    second.type("Pie with cheddar");
    second.wait();
    expect(kept(openWindow()).sort()).toEqual([
      "Pie with cheddar",
      "Pie with leeks and ham",
    ]);
    /* The first is saved: the second's stays. */
    first.keeper.finish();
    expect(kept(openWindow())).toEqual(["Pie with cheddar"]);
  });

  it("a new one can be started beside another, and each page finds its own", () => {
    const store = openWindow();
    const first = openForm(store, "new-recipe");
    first.type("Pie");
    first.leave();
    const page = openForm(store, "new-recipe");
    expect(page.page.text).toBe("Pie");
    page.keeper.startNew();
    expect(page.page.text).toBe("");
    expect(page.keeper.getSnapshot().others).toMatchObject([{ title: "Pie" }]);
    vi.setSystemTime(NOON + 60_000);
    page.type("Soup");
    page.leave();

    /* The newest, unless the page knows which was its own. */
    const plain = openForm(store, "new-recipe");
    expect(plain.page.text).toBe("Soup");
    const [pie] = plain.keeper.getSnapshot().others;
    plain.leave();
    const own = openForm(store, "new-recipe", {
      memory: { read: () => pie.about, write: () => undefined },
    });
    expect(own.page.text).toBe("Pie");
    own.keeper.open(own.keeper.getSnapshot().others[0].about);
    expect(own.page.text).toBe("Soup");
    expect(kept(store).sort()).toEqual(["Pie", "Soup"]);
  });

  it("a page that came with something of its own only offers them", () => {
    const store = openWindow();
    const form = openForm(store, "new-recipe");
    form.type("Pie");
    form.leave();
    const shared = openForm(store, "new-recipe", { auto: false, says: "Dal" });
    expect(shared.page.text).toBe("Dal");
    expect(shared.keeper.getSnapshot().others).toMatchObject([
      { title: "Pie" },
    ]);
  });

  it("what an import fills over waits as a draft of its own", () => {
    const store = openWindow();
    const form = openForm(store, "new-recipe/job/1");
    form.type("Half a pie");
    form.keeper.setAside("new-recipe");
    form.page.text = "Imported pie";
    form.leave();
    expect(store.all(draft)).toMatchObject([
      {
        about: expect.stringMatching(/^new-recipe~/),
        value: { title: "Half a pie" },
      },
    ]);
  });
});

describe("whose it is", () => {
  it("waits until it is known who is here, and is nobody else's", () => {
    const first = openForm(openWindow("roger"), "recipe/pie");
    first.type("Pie");
    first.leave();

    const store = openWindow(null);
    const form = openForm(store, "recipe/pie");
    expect(form.page.text).toBe("");
    store.belongTo("roger");
    expect(form.page.text).toBe("Pie");
    form.leave();

    const other = openWindow(null);
    const theirs = openForm(other, "recipe/pie");
    other.belongTo("ann");
    expect(theirs.page.text).toBe("");
    expect(kept(other)).toEqual([]);
  });

  it("typing on its way to storage at sign-out never lands", () => {
    const [here, there] = [openWindow(), openWindow()];
    const form = openForm(here, "recipe/pie");
    const beside = openForm(there, "recipe/soup");
    form.type("Pie");
    beside.type("Soup");
    here.signedOut();
    form.leave();
    beside.wait();
    expect(kept(openWindow())).toEqual([]);
    /* The other window's form says that it keeps nothing any more. */
    expect(beside.keeper.getSnapshot().unkept).toBe(true);
  });

  it("is not made while a sign-in has run out, and goes on with the same person", () => {
    const store = openWindow();
    const form = openForm(store, "recipe/pie");
    form.type("Pie");
    form.wait();
    store.belongTo(null);
    form.type("Pie with leeks");
    form.wait();
    expect(kept(store)).toEqual(["Pie"]);
    store.belongTo("roger");
    form.leave();
    expect(kept(store)).toEqual(["Pie with leeks"]);
  });
});

it("says so when the device has no room", () => {
  const store = openWindow();
  const form = openForm(store, "recipe/pie");
  const full = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
    throw new DOMException("full", "QuotaExceededError");
  });
  form.type("Pie");
  form.wait();
  expect(form.keeper.getSnapshot().unkept).toBe(true);
  full.mockRestore();
  form.type("Pie with leeks");
  form.wait();
  expect(form.keeper.getSnapshot().unkept).toBe(false);
  expect(kept(openWindow())).toEqual(["Pie with leeks"]);
});
