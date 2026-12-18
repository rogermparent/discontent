import { afterEach, describe, expect, it } from "vitest";
import type { Group, Recipe } from "recipe-website-common/controller/types";
import {
  addItems,
  BrowserListError,
  browserListSettings,
  browserListSummary,
  clearChecked,
  MAX_BROWSER_LIST_ITEMS,
  newBrowserList,
  parseBrowserList,
  removeItems,
  renameList,
  setAisle,
  tickItems,
  typedItem,
  type BrowserShoppingList,
} from "recipe-website-common/util/browserShoppingLists";
import {
  collectShoppingAdd,
  gatherShoppingSources,
  linkedRecipeSlugs,
  ShoppingAddError,
  sourcesReads,
} from "recipe-website-common/util/shoppingAdd";
import { buildShoppingView } from "recipe-website-common/util/shoppingView";
import { readVariations } from "recipe-website-common/util/readChoices";
import {
  FALLBACK_KEY,
  ListStore,
  orderLists,
  indexedDbBackend,
  storageBackend,
} from "../websites/recipe-website/export/src/shopping/store";

/*
 * 66d2: the static export's shopping lists — what an add puts on a list
 * (the editor's rules, over the recipes a page bakes in at build) and the
 * browser list store's changes and fallback backend.
 */

const DATE = 1_760_000_000_000;

function recipe(name: string, lines: string[], extra: Partial<Recipe> = {}) {
  return {
    name,
    date: DATE,
    ingredients: lines.map((ingredient) => ({ ingredient })),
    ...extra,
  } as Recipe;
}

const RECIPES: Record<string, Recipe> = {
  lemonade: recipe("Lemonade", [
    "1 cup lemon juice",
    "1 batch [Simple Syrup](/recipe/simple-syrup)",
    "4 cups water",
  ]),
  "simple-syrup": recipe("Simple Syrup", ["1 cup sugar", "1 cup water"]),
  pancakes: recipe("Pancakes", ["2 cups flour", "2 eggs"]),
  omelette: recipe("Omelette", ["6 eggs", "1 onion"]),
  /* The alternatives fixture of `alternatives.test.ts`, cut down. */
  dough: {
    name: "Dough",
    date: DATE,
    ingredients: [
      { ingredient: "500 g bread flour" },
      { ingredient: "For the bagels", type: "heading", choice: "Then make" },
      { ingredient: "2 tbsp molasses" },
      { ingredient: "For the pretzels", type: "heading", choice: "Then make" },
      { ingredient: "1/4 cup baking soda" },
    ],
    instructions: [
      { text: "Mix." },
      {
        name: "Bagels",
        choice: "Then make",
        instructions: [{ text: "Boil with the molasses." }],
      },
      {
        name: "Pretzels",
        choice: "Then make",
        instructions: [{ text: "Dip in the soda bath." }],
      },
    ],
  } as Recipe,
};

const GROUPS: Record<string, Group> = {
  week: {
    name: "Week",
    date: DATE,
    kind: "meal-plan",
    items: [
      { recipe: "pancakes", scale: "2", label: "Sun" },
      { group: "dinners", label: "Dinners" },
      { recipe: "dough", variation: { picks: { "then-make": "pretzels" } } },
    ],
  },
  dinners: {
    name: "Dinners",
    date: DATE,
    kind: "meal-plan",
    items: [
      { recipe: "omelette", label: "Mon" },
      { recipe: "gone", label: "Tue" },
    ],
  },
};

const reads = {
  readRecipe: async (slug: string) => RECIPES[slug] ?? null,
  readGroup: async (slug: string) => GROUPS[slug] ?? null,
};

function counter() {
  let n = 0;
  return () => `id-${++n}`;
}

describe("collectShoppingAdd (66d2, the editor's add rules)", () => {
  it("opens a sub-recipe and scales every line by the reader's scale", async () => {
    const { added, warnings } = await collectShoppingAdd(
      { recipe: "lemonade", scale: "2" },
      reads,
      { newId: counter() },
    );
    expect(warnings).toEqual([]);
    expect(
      added.map(({ text, scale, recipe, recipeName, for: path }) => ({
        text,
        scale,
        recipe,
        recipeName,
        for: path,
      })),
    ).toEqual([
      {
        text: "1 cup lemon juice",
        scale: "2",
        recipe: "lemonade",
        recipeName: "Lemonade",
        for: undefined,
      },
      {
        text: "1 cup sugar",
        scale: "2",
        recipe: "lemonade",
        recipeName: "Lemonade",
        for: [expect.objectContaining({ slug: "simple-syrup" })],
      },
      {
        text: "1 cup water",
        scale: "2",
        recipe: "lemonade",
        recipeName: "Lemonade",
        for: [expect.objectContaining({ slug: "simple-syrup" })],
      },
      {
        text: "4 cups water",
        scale: "2",
        recipe: "lemonade",
        recipeName: "Lemonade",
        for: undefined,
      },
    ]);
    expect(added.map((item) => item.id)).toEqual([
      "id-1",
      "id-2",
      "id-3",
      "id-4",
    ]);
  });

  it("adds the reader's pick among a recipe's alternatives", async () => {
    const { added } = await collectShoppingAdd(
      { recipe: "dough", picks: { "then-make": "pretzels" } },
      reads,
      { newId: counter() },
    );
    expect(added.map((item) => item.text)).toEqual([
      "500 g bread flour",
      "1/4 cup baking soda",
    ]);
  });

  it("walks a plan: nested plans, row scales times the plan's, variations, warnings", async () => {
    const { added, warnings, missing } = await collectShoppingAdd(
      { group: "week", scale: "2" },
      reads,
      { newId: counter() },
    );
    expect(
      added.map(({ text, scale, recipe, via }) => ({
        text,
        scale,
        recipe,
        via,
      })),
    ).toEqual([
      { text: "2 cups flour", scale: "4", recipe: "pancakes", via: ["week"] },
      { text: "2 eggs", scale: "4", recipe: "pancakes", via: ["week"] },
      {
        text: "6 eggs",
        scale: "2",
        recipe: "omelette",
        via: ["week", "dinners"],
      },
      {
        text: "1 onion",
        scale: "2",
        recipe: "omelette",
        via: ["week", "dinners"],
      },
      { text: "500 g bread flour", scale: "2", recipe: "dough", via: ["week"] },
      {
        text: "1/4 cup baking soda",
        scale: "2",
        recipe: "dough",
        via: ["week"],
      },
    ]);
    expect(missing).toEqual({ recipes: ["gone"], groups: [] });
    expect(warnings).toEqual(["Skipped recipes that do not exist: gone."]);
  });

  it("refuses a recipe or a plan that does not exist", async () => {
    await expect(
      collectShoppingAdd({ recipe: "nope" }, reads, { newId: counter() }),
    ).rejects.toBeInstanceOf(ShoppingAddError);
    await expect(
      collectShoppingAdd({ group: "nope" }, reads, { newId: counter() }),
    ).rejects.toBeInstanceOf(ShoppingAddError);
  });
});

describe("a browser list's view (66d2)", () => {
  it("merges and leaves off as the editor's list does", async () => {
    const { added } = await collectShoppingAdd(
      { recipe: "lemonade" },
      {
        ...reads,
        readRecipe: async (slug) =>
          slug === "lemonade"
            ? recipe("Lemonade", [
                "1 cup lemon juice",
                "1 batch [Simple Syrup](/recipe/simple-syrup)",
                "1/4 cup sugar",
                "4 cups water",
              ])
            : (RECIPES[slug] ?? null),
      },
      { newId: counter() },
    );
    const list = addItems(newBrowserList("main", "", 0), added, 1);
    const view = buildShoppingView(
      list.items,
      browserListSettings(list),
      [],
      undefined,
      [],
      { rules: [] },
    );
    const labels = view.stores.flatMap((store) =>
      store.sections.flatMap((section) => section.rows.map((row) => row.label)),
    );
    expect(labels).toEqual(["1 cup lemon juice", "1¼ cups granulated sugar"]);
    expect(view.leftOff.map((entry) => entry.row.label)).toEqual([
      "5 cups water",
    ]);
  });
});

/* The 66d2 review's cases: an "X or Y" line linking a recipe on each side
 * (65k), a plan row's fill-in (65k2) and a leftover row (58e1). */
const PIE: Recipe = recipe("Blueberry Pie", [
  "1 [pie crust](/recipe/pie-crust) (chilled) butter or shortening",
  "5 cups blueberries",
]);
const VARIANT_RECIPES: Record<string, Recipe> = {
  pie: PIE,
  "pie-crust": recipe("Pie Crust", ["2 1/2 cups flour", "1 cup cold fat"]),
  thumbprints: {
    ...recipe("Thumbprints", ["2 cups flour", "1/2 cup raspberry jam"]),
    ingredients: [
      { ingredient: "2 cups flour" },
      {
        ingredient: "1/2 cup raspberry jam",
        fills: [{ name: "jam", words: "raspberry" }],
      },
    ],
  } as Recipe,
  soup: recipe("Soup", ["1 onion"]),
};
const VARIANT_GROUPS: Record<string, Group> = {
  days: {
    name: "Days",
    date: DATE,
    kind: "meal-plan",
    items: [
      { recipe: "thumbprints", variation: { fills: { jam: "apricot" } } },
      { recipe: "soup", cook: "c1", label: "Mon dinner" },
      { recipe: "soup", from: "c1", label: "Tue lunch" },
    ],
  },
};
const variantReads = {
  readRecipe: async (slug: string) => VARIANT_RECIPES[slug] ?? null,
  readGroup: async (slug: string) => VARIANT_GROUPS[slug] ?? null,
};

describe("variations, fill-ins and leftovers, baked (66d2 review)", () => {
  it("bakes the sub-recipe a picked side of an X-or-Y line links, and adds it", async () => {
    /* As written the line is a choice, so it opens no sub-recipe; the side
     * picked ("… (chilled) butter") does. */
    const choice = readVariations(PIE).lines![0];
    const side = choice.sides.find((each) => each.slug === "butter")!;
    const sources = await gatherShoppingSources(
      { recipe: "pie" },
      variantReads,
    );
    expect(Object.keys(sources.recipes).sort()).toEqual(["pie", "pie-crust"]);
    const input = { recipe: "pie", picks: { [choice.key]: side.slug } };
    const baked = await collectShoppingAdd(
      input,
      sourcesReads(JSON.parse(JSON.stringify(sources))),
      { newId: counter() },
    );
    const direct = await collectShoppingAdd(input, variantReads, {
      newId: counter(),
    });
    expect(baked).toEqual(direct);
    expect(baked.warnings).toEqual([]);
    const texts = baked.added.map((item) => item.text);
    expect(texts).toContain("2 1/2 cups flour");
    expect(texts).toContain("1 cup cold fat");
    expect(texts).toContain("5 cups blueberries");
    expect(texts.join(" ")).not.toContain("double crust");
  });

  it("adds a plan row's fill-in, and buys a leftover once", async () => {
    const sources = await gatherShoppingSources(
      { group: "days" },
      variantReads,
    );
    const baked = await collectShoppingAdd(
      { group: "days" },
      sourcesReads(JSON.parse(JSON.stringify(sources))),
      { newId: counter() },
    );
    expect(baked).toEqual(
      await collectShoppingAdd({ group: "days" }, variantReads, {
        newId: counter(),
      }),
    );
    expect(baked.added.map((item) => item.text)).toEqual([
      "2 cups flour",
      "1/2 cup apricot jam",
      "1 onion",
    ]);
    expect(baked.added[1].fills).toEqual(["jam:apricot"]);
  });

  it("reads every recipe a line links", () => {
    expect(
      linkedRecipeSlugs(
        "[A](/recipe/a) or [B](https://x.example/recipe/b%C3%A9?s=1), [A again](/recipe/a)",
      ),
    ).toEqual(["a", "bé"]);
  });

  it("lets a failed read fail the bake, not read as missing", async () => {
    await expect(
      gatherShoppingSources(
        { recipe: "pie" },
        {
          readRecipe: async () => {
            throw new Error("EIO");
          },
          readGroup: async () => null,
        },
      ),
    ).rejects.toThrow("EIO");
  });
});

describe("gatherShoppingSources (66d2, baked at build)", () => {
  it("bakes a recipe and its sub-recipes, trimmed to what an add reads", async () => {
    const sources = await gatherShoppingSources({ recipe: "lemonade" }, reads);
    expect(Object.keys(sources.recipes).sort()).toEqual([
      "lemonade",
      "simple-syrup",
    ]);
    expect(Object.keys(sources.recipes["lemonade"]!).sort()).toEqual([
      "ingredients",
      "name",
    ]);
    expect(sources.groups).toEqual({});
  });

  it("bakes a plan's tree, marking what does not exist", async () => {
    const sources = await gatherShoppingSources({ group: "week" }, reads);
    expect(Object.keys(sources.groups).sort()).toEqual(["dinners", "week"]);
    expect(sources.recipes["gone"]).toBeNull();
    expect(Object.keys(sources.recipes).sort()).toEqual([
      "dough",
      "gone",
      "omelette",
      "pancakes",
    ]);
  });

  it("adds from the baked sources exactly as from the content", async () => {
    for (const input of [
      { recipe: "lemonade", scale: "3/2" },
      { group: "week", scale: "2" },
    ]) {
      const sources = await gatherShoppingSources(input, reads);
      /* Through JSON, as the page hands it to the browser. */
      const baked = sourcesReads(JSON.parse(JSON.stringify(sources)));
      expect(
        await collectShoppingAdd(input, baked, { newId: counter() }),
      ).toEqual(await collectShoppingAdd(input, reads, { newId: counter() }));
    }
  });
});

describe("browser shopping lists (66d2)", () => {
  const T = 1_000;
  const list = () => newBrowserList("main", "", T);

  it("makes the main list as 'Main list', and refuses a nameless other", () => {
    expect(list()).toMatchObject({ id: "main", name: "Main list", items: [] });
    expect(() => newBrowserList("x", "   ", T)).toThrow(BrowserListError);
    expect(newBrowserList("x", "  Market  day ", T).name).toBe("Market day");
  });

  it("adds, ticks, removes and clears what was bought", () => {
    let current = addItems(
      list(),
      [typedItem("2 lemons", "a"), typedItem("foil", "b")],
      T + 1,
    );
    expect(current.items.map((item) => item.text)).toEqual([
      "2 lemons",
      "foil",
    ]);
    expect(current.items[0].manual).toBe(true);
    /* The same item twice is one line. */
    current = addItems(current, [typedItem("2 lemons", "a")], T + 2);
    expect(current.items).toHaveLength(2);
    current = tickItems(current, ["a"], true, T + 3);
    expect(current.items[0].checked).toBe(true);
    expect(browserListSummary(current)).toMatchObject({
      main: true,
      items: 2,
      left: 1,
    });
    current = clearChecked(current, T + 4);
    expect(current.items.map((item) => item.id)).toEqual(["b"]);
    current = removeItems(current, ["b"], T + 5);
    expect(current.items).toEqual([]);
    /* Each change is newer than the last, even with a clock that stood still. */
    expect(current.updated).toBe(T + 5);
    expect(tickItems(current, [], true, 0).updated).toBe(T + 6);
  });

  it("refuses a blank typed line and an add past the cap", () => {
    expect(() => typedItem("  ", "x")).toThrow(BrowserListError);
    const many = Array.from({ length: MAX_BROWSER_LIST_ITEMS + 1 }, (_, n) =>
      typedItem(`thing ${n}`, `i${n}`),
    );
    expect(() => addItems(list(), many, T)).toThrow(/at most/);
  });

  it("renames its own lists only, and keeps aisle choices by the view's key", () => {
    expect(() => renameList(list(), "Other", T)).toThrow(BrowserListError);
    const other = newBrowserList("x", "Party", T);
    expect(renameList(other, "Picnic", T + 1).name).toBe("Picnic");
    const eggs = addItems(other, [typedItem("2 Eggs", "e")], T);
    const routed = setAisle(eggs, "Eggs", "frozen", T + 1);
    expect(routed.aisleOverrides).toEqual({ egg: "frozen" });
    const view = buildShoppingView(routed.items, browserListSettings(routed));
    expect(view.stores[0].sections.map((section) => section.aisle)).toEqual([
      "frozen",
    ]);
  });

  it("reads a stored record leniently", () => {
    expect(parseBrowserList(null)).toBeNull();
    expect(parseBrowserList({ id: "x" })).toBeNull();
    expect(
      parseBrowserList({
        id: "x",
        name: "Party",
        items: [{ id: "a", text: "salt" }, { nope: true }],
        aisleOverrides: { salt: "spices", bad: "moon" },
      }),
    ).toMatchObject({
      id: "x",
      items: [{ id: "a", text: "salt" }],
      aisleOverrides: { salt: "spices" },
    });
  });
});

describe("the list store over localStorage (66d2's fallback)", () => {
  const stores: ListStore[] = [];
  afterEach(() => {
    for (const store of stores.splice(0)) store.close();
  });

  function memory() {
    const values = new Map<string, string>();
    return {
      values,
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => void values.set(key, value),
    };
  }

  it("shows the main list before anything is written, then keeps every change", async () => {
    const storage = memory();
    const store = new ListStore(
      Promise.resolve(storageBackend(storage)),
      `test-${Math.random()}`,
    );
    stores.push(store);
    expect((await store.reload()).lists.map((each) => each.id)).toEqual([
      "main",
    ]);
    expect(storage.values.has(FALLBACK_KEY)).toBe(false);

    await store.changeList("main", (current) =>
      addItems(current, [typedItem("milk", "m")], 5),
    );
    await store.change("z", () => newBrowserList("z", "Party", 10));
    await store.changeList("z", (current) => tickItems(current, [], true, 11));

    /* A second store over the same storage — a reload, or another tab. */
    const again = new ListStore(
      Promise.resolve(storageBackend(storage)),
      `test-${Math.random()}`,
    );
    stores.push(again);
    const { lists, backend } = await again.reload();
    expect(backend).toBe("localstorage");
    expect(lists.map((each) => [each.id, each.items.length])).toEqual([
      ["main", 1],
      ["z", 0],
    ]);

    /* Deleting a list; a change to a list that is gone is refused. */
    await again.change("z", () => null);
    expect((await again.reload()).lists.map((each) => each.id)).toEqual([
      "main",
    ]);
    await expect(again.changeList("z", (current) => current)).rejects.toThrow(
      /gone/,
    );
  });

  it("never replaces lists it can't read with empty ones, and keeps what it read", async () => {
    const storage = memory();
    const store = new ListStore(
      Promise.resolve(storageBackend(storage)),
      `test-${Math.random()}`,
    );
    stores.push(store);
    await store.changeList("main", (current) =>
      addItems(current, [typedItem("milk", "m")], 5),
    );
    storage.setItem(FALLBACK_KEY, "{not json");
    const after = await store.reload();
    /* The read failed: the lists last read stay, with the error said. */
    expect(after.error).toMatch(/Couldn't read your lists/);
    expect(after.lists[0].items.map((item) => item.text)).toEqual(["milk"]);
    /* And no write lands over what is stored. */
    await expect(
      store.changeList("main", (current) =>
        addItems(current, [typedItem("eggs", "e")], 6),
      ),
    ).rejects.toThrow(/can't be read/);
    expect(storage.values.get(FALLBACK_KEY)).toBe("{not json");

    /* A first read that fails shows no main list at all. */
    const fresh = new ListStore(
      Promise.resolve(storageBackend(storage)),
      `test-${Math.random()}`,
    );
    stores.push(fresh);
    const first = await fresh.reload();
    expect(first.ready).toBe(false);
    expect(first.error).toBeDefined();
  });

  it("stores v, keeps fields it doesn't know, and leaves a newer or unreadable record alone", async () => {
    const storage = memory();
    const later = {
      ...newBrowserList("main", "", 1),
      v: 1,
      pinned: ["x"],
    };
    const newer = { ...newBrowserList("n", "Newer", 1), v: 2 };
    const broken = { id: "b", name: 7 };
    storage.setItem(FALLBACK_KEY, JSON.stringify([later, newer, broken]));
    const store = new ListStore(
      Promise.resolve(storageBackend(storage)),
      `test-${Math.random()}`,
    );
    stores.push(store);
    await store.changeList("main", (current) =>
      addItems(current, [typedItem("milk", "m")], 5),
    );
    const stored = JSON.parse(storage.values.get(FALLBACK_KEY)!) as Array<
      Record<string, unknown>
    >;
    expect(stored[0]).toMatchObject({ id: "main", v: 1, pinned: ["x"] });
    expect((stored[0].items as unknown[]).length).toBe(1);

    await expect(
      store.changeList("n", (current) => renameList(current, "Mine", 6)),
    ).rejects.toThrow(/newer version/);
    await expect(store.change("n", () => null)).rejects.toThrow(/newer/);
    await expect(
      store.change("b", () => newBrowserList("b", "Fresh", 7)),
    ).rejects.toThrow(/can't be read/);
    const again = JSON.parse(storage.values.get(FALLBACK_KEY)!);
    expect(again.slice(1)).toEqual([newer, broken]);
  });

  it("orders the main list first, then the newest", () => {
    const at = (id: string, iso: string): BrowserShoppingList => ({
      ...newBrowserList(id, id, 0),
      created: iso,
    });
    expect(
      orderLists([
        at("old", "2026-01-01T00:00:00Z"),
        at("main", "2026-02-01T00:00:00Z"),
        at("new", "2026-03-01T00:00:00Z"),
      ]).map((each) => each.id),
    ).toEqual(["main", "new", "old"]);
  });
});

/*
 * The IndexedDB backend over a small stand-in (no IndexedDB in Node): an
 * aborted transaction rejects (it used to hang), and a connection the
 * browser closed — an iOS app back from the background — is opened again
 * once.
 */
describe("the list store over IndexedDB (66d2 review)", () => {
  type Handler =
    ((event: { target: unknown; preventDefault(): void }) => void) | null;
  interface FakeTx {
    error: DOMException | null;
    oncomplete: Handler;
    onerror: Handler;
    onabort: Handler;
    abort(): void;
    objectStore(): unknown;
  }

  function fakeDb(
    records: Map<string, unknown>,
    { closed = false, failPut = false } = {},
  ) {
    const db = {
      closed,
      onversionchange: null as null | (() => void),
      onclose: null as null | (() => void),
      close() {
        db.closed = true;
      },
      transaction(): FakeTx {
        if (db.closed) {
          throw new DOMException(
            "The database connection is closing.",
            "InvalidStateError",
          );
        }
        const staged = new Map(records);
        let aborted = false;
        const tx: FakeTx = {
          error: null,
          oncomplete: null,
          onerror: null,
          onabort: null,
          abort() {
            aborted = true;
          },
          objectStore: () => ({
            get(id: string) {
              const request = {
                result: undefined as unknown,
                onsuccess: null as null | (() => void),
              };
              queueMicrotask(() => {
                request.result = staged.get(id);
                request.onsuccess?.();
                finish();
              });
              return request;
            },
            getAll() {
              const request = {
                result: [] as unknown[],
                onsuccess: null as null | (() => void),
                onerror: null,
              };
              queueMicrotask(() => {
                request.result = [...staged.values()];
                request.onsuccess?.();
                finish();
              });
              return request;
            },
            put(value: { id: string }) {
              if (failPut) {
                tx.error = new DOMException(
                  "Quota exceeded",
                  "QuotaExceededError",
                );
                aborted = true;
                return;
              }
              staged.set(value.id, value);
            },
            delete(id: string) {
              staged.delete(id);
            },
          }),
        };
        const event = { target: null, preventDefault() {} };
        const finish = () =>
          queueMicrotask(() => {
            if (aborted) {
              tx.onabort?.(event);
              return;
            }
            for (const key of [...records.keys()]) records.delete(key);
            for (const [key, value] of staged) records.set(key, value);
            tx.oncomplete?.(event);
          });
        return tx;
      },
    };
    return db;
  }

  it("rejects an aborted change, with the reason, instead of hanging", async () => {
    const records = new Map<string, unknown>();
    const backend = indexedDbBackend(fakeDb(records) as unknown as IDBDatabase);
    await expect(
      backend.update("z", () => {
        throw new BrowserListError("That list is gone.");
      }),
    ).rejects.toThrow("That list is gone.");

    const full = indexedDbBackend(
      fakeDb(records, { failPut: true }) as unknown as IDBDatabase,
    );
    await expect(
      full.update("main", () => newBrowserList("main", "", 1)),
    ).rejects.toThrow("Quota exceeded");
    expect(records.size).toBe(0);
  });

  it("opens the connection again once when the browser closed it", async () => {
    const records = new Map<string, unknown>();
    let opens = 0;
    const backend = indexedDbBackend(
      fakeDb(records, { closed: true }) as unknown as IDBDatabase,
      {
        open: async () => {
          opens += 1;
          return fakeDb(records) as unknown as IDBDatabase;
        },
      },
    );
    const made = await backend.update("main", () =>
      newBrowserList("main", "", 1),
    );
    expect(made?.id).toBe("main");
    expect(opens).toBe(1);
    expect((await backend.readAll()).map((list) => list.id)).toEqual(["main"]);
    expect(records.get("main")).toMatchObject({ v: 1 });
  });

  it("closes, and says so, when another tab upgrades the database", async () => {
    const db = fakeDb(new Map());
    let told = 0;
    indexedDbBackend(db as unknown as IDBDatabase, {
      onVersionChange: () => (told += 1),
    });
    db.onversionchange?.();
    expect(db.closed).toBe(true);
    expect(told).toBe(1);
  });
});
