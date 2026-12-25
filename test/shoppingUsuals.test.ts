// @vitest-environment node
//
// The shopping list's usuals (`docs/shopping-usuals.md`): the committed file,
// and what was typed and bought lately, read from a real repository's history.
import { mkdtemp, outputFile, readFile, rm } from "fs-extra";
import { tmpdir } from "os";
import { join } from "path";
import { simpleGit, type SimpleGit } from "simple-git";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CurationContext } from "../websites/recipe-website/editor/controller/curation/context";
import type { ShoppingItem } from "../websites/recipe-website/common/util/shoppingTypes";
import { patchInventory } from "../websites/recipe-website/editor/controller/curation/inventory";
import {
  addToShopping,
  clearShopping,
  patchShopping,
} from "../websites/recipe-website/editor/controller/curation/shopping";
import {
  SHOPPING_USUALS_FILE,
  changeShoppingUsuals,
  readShoppingUsuals,
  readUsualsHistory,
} from "../websites/recipe-website/editor/controller/curation/shoppingUsuals";
import {
  parseUsuals,
  usualOffers,
  usualRows,
} from "../websites/recipe-website/common/util/shoppingUsuals";

vi.setConfig({ testTimeout: 30_000 });

const DAY = 86_400_000;
const NOW = Date.UTC(2027, 0, 10, 12);
const NONE = { items: [], declined: [] };

/** A line typed `days` ago. */
const typed = (text: string, days: number) => ({ text, at: NOW - days * DAY });

describe("what is offered", () => {
  it("what was typed in four of the last six weeks, as last typed", () => {
    const lines = [
      typed("milk", 36),
      typed("milk", 29),
      typed("2% milk", 22),
      ...[1, 8, 15].map((days) => typed("1 gallon milk", days)),
      ...[1, 8, 15, 22].map((days) => typed("coffee", days)),
      /* Three weeks, and four times in one. */
      ...[1, 8, 15].map((days) => typed("butter", days)),
      ...[1, 2, 3, 4].map((days) => typed("limes", days)),
      /* Every week, until two months ago. */
      ...[43, 50, 57, 64].map((days) => typed("oat milk", days)),
    ];
    expect(usualOffers(lines, NONE, NOW)).toEqual([
      { text: "1 gallon milk", name: "milk", weeks: 6 },
      { text: "coffee", name: "coffee", weeks: 4 },
    ]);
    expect(
      usualOffers(lines, { items: ["milk"], declined: ["coffee"] }, NOW),
    ).toEqual([]);
  });

  it("asks about three at most", () => {
    const lines = ["milk", "eggs", "bread", "coffee"].flatMap((text) =>
      [1, 8, 15, 22].map((days) => typed(text, days)),
    );
    expect(usualOffers(lines, NONE, NOW)).toHaveLength(3);
  });
});

describe("what one tap adds", () => {
  it("knows what is on the list and what was bought this week", () => {
    expect(
      usualRows(
        ["1 gallon milk", "eggs", "bread", "coffee"],
        [{ id: "1", text: "3 large eggs, beaten", recipe: "cake" }],
        [typed("bread", 2), typed("coffee", 9)],
        NOW,
      ).map(({ text, onList, bought }) => [text, onList, bought]),
    ).toEqual([
      ["1 gallon milk", false, undefined],
      ["eggs", true, undefined],
      ["bread", false, NOW - 2 * DAY],
      ["coffee", false, undefined],
    ]);
  });

  it("a line ticked and never cleared was bought: it can go on again", () => {
    const rows = (...items: ShoppingItem[]) =>
      usualRows(["1 gallon milk"], items, [], NOW).map(
        ({ onList, ticked }) => ({ onList, ticked }),
      );
    const old = { id: "1", text: "milk", manual: true, checked: true } as const;
    expect(rows(old)).toEqual([{ onList: false, ticked: true }]);
    expect(rows(old, { id: "2", text: "2 cups milk" })).toEqual([
      { onList: true, ticked: false },
    ]);
  });

  it("reads a broken file as what it can", () => {
    expect(parseUsuals({ items: ["milk", 3, "Milk", " eggs "] })).toEqual({
      items: ["milk", "eggs"],
      declined: [],
    });
    expect(parseUsuals("milk")).toEqual(NONE);
  });
});

describe("in the content repository", () => {
  let directory: string;
  let git: SimpleGit;
  let ctx: CurationContext;

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), "usuals-"));
    git = simpleGit({ baseDir: directory });
    await git.init();
    await git.addConfig("user.email", "curator@test.local");
    await git.addConfig("user.name", "Test Curator");
    await outputFile(join(directory, "README.md"), "content\n");
    await git.add(".");
    await git.commit("Initial commit");
    ctx = {
      contentDirectory: directory,
      author: { name: "Test Curator", email: "curator@test.local" },
    };
  });
  afterEach(() => rm(directory, { recursive: true, force: true }));

  const subjects = async () =>
    (await git.log()).all.map((commit) => commit.message);

  it("keeps the usuals in one file, a commit a change", async () => {
    expect(await readShoppingUsuals(ctx)).toEqual(NONE);
    await changeShoppingUsuals(ctx, { add: ["milk", "  sandwich   bread "] });
    await changeShoppingUsuals(ctx, { add: ["1 gallon milk"] });
    await changeShoppingUsuals(ctx, { decline: ["gum"] });
    await changeShoppingUsuals(ctx, { remove: ["sandwich bread"] });
    expect(await readShoppingUsuals(ctx)).toEqual({
      items: ["1 gallon milk"],
      declined: ["gum"],
    });
    expect(
      await readFile(join(directory, SHOPPING_USUALS_FILE), "utf8"),
    ).toMatch(/^\{\n {2}"items": \[\n {4}"1 gallon milk"\n/);
    expect((await subjects()).slice(0, 4)).toEqual([
      "Update shopping usuals: −sandwich bread",
      "Update shopping usuals: not gum",
      "Update shopping usuals: +milk",
      "Update shopping usuals: +milk +sandwich bread",
    ]);
    /* Nothing new: no commit. Turned down, then wanted: a usual. */
    await changeShoppingUsuals(ctx, { add: ["1 gallon milk"] });
    expect(await subjects()).toHaveLength(5);
    expect(await changeShoppingUsuals(ctx, { add: ["gum"] })).toEqual({
      items: ["1 gallon milk", "gum"],
      declined: [],
    });
    await expect(
      changeShoppingUsuals(ctx, { add: ["x".repeat(301)] }),
    ).rejects.toThrow();
  });

  it("reads what was typed and bought from the list's own history", async () => {
    await addToShopping(ctx, { items: ["milk", "eggs", "batteries"] });
    const { items } = await patchShopping(ctx, { names: ["milk"] });
    /* Cleared unticked: never bought. */
    await patchShopping(ctx, {
      remove: items.filter((i) => i.text === "batteries").map((i) => i.id),
    });
    await clearShopping(ctx, {});
    await patchInventory(ctx, { add: ["bread"] });
    /* After it in the file, so bread's own line gains a comma. */
    await patchInventory(ctx, { add: ["olive oil"] });

    const texts = (lines: { text: string }[]) =>
      lines.map((line) => line.text).sort();
    const history = await readUsualsHistory(ctx);
    expect(texts(history.typed)).toEqual(["batteries", "eggs", "milk"]);
    expect(texts(history.bought)).toEqual(["bread", "milk", "olive oil"]);
    expect(Math.abs(history.typed[0].at - Date.now())).toBeLessThan(60_000);

    /* Eight days on, what was bought is a while ago; in seven weeks, all. */
    const inAWeek = await readUsualsHistory(ctx, Date.now() + 8 * DAY);
    expect(inAWeek.bought).toEqual([]);
    expect(inAWeek.typed).toHaveLength(3);
    expect(await readUsualsHistory(ctx, Date.now() + 49 * DAY)).toEqual({
      typed: [],
      bought: [],
    });
  });

  it("a recipe's lines are not what was typed", async () => {
    await outputFile(
      join(directory, "shopping/items/01a.json"),
      `${JSON.stringify({ id: "01a", text: "2 eggs", recipe: "cake" }, null, 2)}\n`,
    );
    await git.add(".");
    await git.commit("Update shopping list: +Cake");
    expect((await readUsualsHistory(ctx)).typed).toEqual([]);
  });

  it("knows nothing outside a repository", async () => {
    await rm(join(directory, ".git"), { recursive: true });
    expect(await readUsualsHistory(ctx)).toEqual({ typed: [], bought: [] });
  });
});
