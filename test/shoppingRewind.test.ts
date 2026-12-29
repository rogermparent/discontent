// @vitest-environment node
//
// Rewind on the shopping list (`docs/shopping-rewind.md`): the history of one
// list read from a real repository, and lines put back from it.
import { mkdtemp, outputFile, outputJson, readFile, rm } from "fs-extra";
import { tmpdir } from "os";
import { join } from "path";
import { simpleGit, type SimpleGit } from "simple-git";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CurationContext } from "../websites/recipe-website/editor/controller/curation/context";
import {
  addShoppingLayer,
  addToShopping,
  clearShopping,
  createShoppingList,
  patchShopping,
  putBackShopping,
  readShoppingHistory,
  readShoppingItems,
  readShoppingLayers,
} from "../websites/recipe-website/editor/controller/curation/shopping";
import { shoppingHistory } from "../websites/recipe-website/common/util/shoppingRewind";

vi.setConfig({ testTimeout: 30_000 });

let dir: string;
let git: SimpleGit;
let ctx: CurationContext;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "shopping-rewind-"));
  git = simpleGit(dir);
  await git.init(["-b", "main"]);
  await git.addConfig("user.name", "Test");
  await git.addConfig("user.email", "test@example.com");
  await outputFile(join(dir, "recipes", "one.txt"), "a recipe\n");
  await git.add(".");
  await git.commit("Before any list");
  ctx = {
    contentDirectory: dir,
    author: { name: "Maya", email: "maya@example.com" },
  };
});

afterEach(() => rm(dir, { recursive: true, force: true }));

/** Something else saved in the same repository. */
const other = async (name: string) => {
  await outputFile(join(dir, "recipes", name), `${name}\n`);
  await git.add(".");
  await git.commit(`Recipe ${name}`);
};
const history = async (list = ctx) =>
  shoppingHistory(await readShoppingHistory(list));
const texts = (items: { text: string }[]) => items.map(({ text }) => text);
const idOf = async (text: string) =>
  (await readShoppingItems(ctx)).find((item) => item.text === text)!.id;
const commits = async () => (await git.log()).total;

/** Eggs, milk and flour; eggs ticked, and what was ticked cleared. */
async function aWeek() {
  await addToShopping(ctx, { items: ["6 eggs", "1 gallon milk"] });
  await other("two.txt");
  await addToShopping(ctx, { items: ["2 cups flour"] });
  await patchShopping(ctx, { check: [await idOf("6 eggs")] });
  await other("three.txt");
  await clearShopping(ctx);
}

describe("a list's history", () => {
  it("has each of its saves in words, and no other file's", async () => {
    await aWeek();
    const { lines, words, itemsAt } = await history();
    expect(lines.points.map(({ save }) => words(save))).toEqual([
      "Added 6 eggs and 1 gallon milk",
      "Added 2 cups flour",
      "Ticked 6 eggs",
      "Cleared 6 eggs",
    ]);
    expect(lines.points.every(({ save }) => save.by === "Maya")).toBe(true);
    const at = lines.points.map(({ save }) => texts(itemsAt(save.id)));
    expect(at).toEqual([
      ["6 eggs", "1 gallon milk"],
      ["6 eggs", "1 gallon milk", "2 cups flour"],
      ["6 eggs", "1 gallon milk", "2 cups flour"],
      ["1 gallon milk", "2 cups flour"],
    ]);
    expect(itemsAt(lines.points[2].save.id)[0].checked).toBe(true);
  });

  it("is each list's own", async () => {
    await addToShopping(ctx, { items: ["6 eggs"] });
    const { list } = await createShoppingList(ctx, { name: "Party" });
    const party = { ...ctx, shoppingList: list.id };
    await addToShopping(party, { items: ["ice"] });
    const { lines, words } = await history(party);
    expect(lines.points.map(({ save }) => words(save))).toEqual(["Added ice"]);
    expect((await history()).lines.points).toHaveLength(1);
  });

  it("is empty before there is one", async () => {
    expect((await history()).lines.points).toEqual([]);
  });

  it("keeps the changes another editor made, joined later", async () => {
    await addToShopping(ctx, { items: ["6 eggs"] });
    await git.checkoutLocalBranch("pi");
    await addToShopping(ctx, { items: ["ice"] });
    await git.checkout("main");
    await other("two.txt");
    await addToShopping(ctx, { items: ["bread"] });
    await git.merge(["--no-ff", "pi"]);
    const { lines, itemsAt } = await history();
    expect(lines.branches).toHaveLength(1);
    expect(lines.points).toHaveLength(4);
    expect(texts(itemsAt(lines.points[3].save.id)).sort()).toEqual([
      "6 eggs",
      "bread",
      "ice",
    ]);
  });
});

describe("putting lines back", () => {
  it("puts a cleared line on the list again, to buy, in one commit", async () => {
    await aWeek();
    const { lines, itemsAt } = await history();
    const ticked = lines.points[2].save.id;
    const eggs = itemsAt(ticked)[0];
    const before = await commits();
    const answer = await putBackShopping(ctx, { save: ticked, ids: [eggs.id] });
    expect(answer.changed).toBe(true);
    expect(texts(answer.back)).toEqual(["6 eggs"]);
    const now = await readShoppingItems(ctx);
    expect(now.find(({ id }) => id === eggs.id)).toEqual({
      id: eggs.id,
      text: "6 eggs",
      manual: true,
    });
    expect(now).toHaveLength(3);
    expect(await commits()).toBe(before + 1);
    expect((await git.log()).latest?.message).toBe(
      "Update shopping list: +egg (put back)",
    );

    /* Again: it is there to buy, so nothing is written. */
    const again = await putBackShopping(ctx, { save: ticked, ids: [eggs.id] });
    expect(again).toMatchObject({ changed: false, back: [] });
    expect(await commits()).toBe(before + 1);
  });

  it("unticks what is ticked now, and keeps what else it says now", async () => {
    await addToShopping(ctx, { items: ["6 eggs"] });
    const id = await idOf("6 eggs");
    const save = (await history()).lines.points[0].save.id;
    await patchShopping(ctx, { need: [id], check: [id] });
    await putBackShopping(ctx, { save, ids: [id] });
    const [eggs] = await readShoppingItems(ctx);
    expect(eggs.checked).toBeUndefined();
    expect(eggs.need).toBe(true);
  });

  it("brings back how its lines read, when that went with them", async () => {
    await addToShopping(ctx, { items: ["6 eggs", "1 gallon milk"] });
    const id = await idOf("6 eggs");
    await addShoppingLayer(ctx, {
      ops: [{ op: "rename", ids: [id], name: "brown eggs" }],
    });
    await patchShopping(ctx, { check: [id] });
    const save = (await history()).lines.points.at(-1)!.save.id;
    await clearShopping(ctx);
    expect(await readShoppingLayers(ctx)).toEqual([]);
    await putBackShopping(ctx, { save, ids: [id] });
    expect(await readShoppingLayers(ctx)).toHaveLength(1);
  });

  it("writes only what the history says, never a line that was not there", async () => {
    await aWeek();
    const save = (await history()).lines.points[0].save.id;
    const flour = await idOf("2 cups flour");
    const before = await commits();
    await expect(
      putBackShopping(ctx, { save, ids: [flour] }),
    ).rejects.toMatchObject({ code: "not_found" });
    await expect(
      putBackShopping(ctx, { save: "f".repeat(40), ids: [flour] }),
    ).rejects.toMatchObject({ code: "not_found" });
    await expect(
      putBackShopping(ctx, { save: "HEAD", ids: [flour] }),
    ).rejects.toMatchObject({ code: "validation" });
    await expect(
      putBackShopping(ctx, { save, ids: ["../../settings"] }),
    ).rejects.toMatchObject({ code: "validation" });
    expect(await commits()).toBe(before);
  });

  it("leaves a file that no longer reads out of the list as it was", async () => {
    await addToShopping(ctx, { items: ["6 eggs"] });
    const id = await idOf("6 eggs");
    const file = join(dir, "shopping", "items", `${id}.json`);
    const good = await readFile(file, "utf8");
    await outputFile(file, "{ not json");
    await git.add(".");
    await git.commit("A hand edit gone wrong");
    await outputJson(file, JSON.parse(good));
    const { lines, itemsAt } = await history();
    expect(itemsAt(lines.points[1].save.id)).toEqual([]);
    expect(texts(itemsAt(lines.points[0].save.id))).toEqual(["6 eggs"]);
  });
});
