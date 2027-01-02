// @vitest-environment node
//
// Changes made away from home, made by the editor (`docs/away-changes.md`):
// each once however often it is sent, and a clash never loses one. On a real
// git repository, so what was written is what was committed.

import { mkdtemp, readdir, rm, writeFile } from "fs-extra";
import { tmpdir } from "os";
import { join } from "path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { simpleGit, type SimpleGit } from "simple-git";
import { derivedContentPaths } from "@discontent/cms/content/derivedPaths";
import { closeCachedEnvironments } from "@discontent/cms/lmdb/environmentCache";
import { ulid } from "@discontent/cms/util/ulid";
import type {
  AwayChange,
  AwayResult,
} from "recipe-website-common/util/awayChanges";

import { auth } from "./stub_auth.js";
import { recipeContentTypes } from "../websites/recipe-website/editor/controller/contentTypes";
import type { CurationContext } from "../websites/recipe-website/editor/controller/curation/context";
import { makeAwayChanges } from "../websites/recipe-website/editor/controller/awayChanges";
import {
  readCookedLog,
  addCooked,
  removeCooked,
  tickCooked,
  updateCooked,
} from "../websites/recipe-website/editor/controller/curation/cooked";
import {
  createGroup,
  deleteGroup,
  getGroup,
  updateGroup,
} from "../websites/recipe-website/editor/controller/curation/groups";
import {
  patchInventory,
  readInventory,
  readInventoryDays,
} from "../websites/recipe-website/editor/controller/curation/inventory";
import {
  eatLeftover,
  readLeftovers,
} from "../websites/recipe-website/editor/controller/curation/leftovers";
import {
  createRecipe,
  deleteRecipe,
  updateRecipe,
} from "../websites/recipe-website/editor/controller/curation/recipes";
import {
  clearShopping,
  createShoppingList,
  editShoppingList,
  readShoppingItems,
} from "../websites/recipe-website/editor/controller/curation/shopping";
import { listLinkBatches } from "../websites/recipe-website/editor/controller/curation/linkBatchStore";
import {
  addTokenToUser,
  writeUser,
} from "../websites/recipe-website/editor/src/users";
import { sessionKeyOf } from "../websites/recipe-website/editor/src/pwa/sessionKey";

const route =
  await import("../websites/recipe-website/editor/src/app/api/outbox/route");

vi.setConfig({ testTimeout: 30_000 });

let contentDirectory: string;
let jobs: string;
let git: SimpleGit;
let ctx: CurationContext;

const id = () => ulid().toLowerCase();
const subjects = async () => (await git.log()).all.map((c) => c.message);

async function send(
  ...changes: { id: string; change: AwayChange }[]
): Promise<AwayResult[]> {
  const { results, running } = await makeAwayChanges(ctx, { changes });
  await running;
  return results;
}

const pieOn = (list: string, listName: string): AwayChange => ({
  kind: "list",
  list,
  listName,
  recipe: "pie",
  name: "Pie",
  scale: "2",
});
const pieIn = (group: string): AwayChange => ({
  kind: "plan",
  group,
  groupName: "Week",
  recipe: "pie",
  name: "Pie",
});
const madePie: AwayChange = {
  kind: "made",
  recipe: "pie",
  name: "Pie",
  date: "2026-12-24",
  note: "Less sugar",
  minutes: 80,
};

beforeEach(async () => {
  contentDirectory = await mkdtemp(join(tmpdir(), "away-changes-"));
  jobs = await mkdtemp(join(tmpdir(), "away-changes-jobs-"));
  git = simpleGit({ baseDir: contentDirectory });
  await git.init();
  await git.addConfig("user.email", "curator@test.local");
  await git.addConfig("user.name", "Test Curator");
  await git.addConfig("commit.gpgsign", "false");
  await writeFile(
    join(contentDirectory, ".gitignore"),
    derivedContentPaths(recipeContentTypes),
  );
  await git.add(".");
  await git.commit("Initial commit");
  ctx = {
    contentDirectory,
    author: { name: "Test Curator", email: "curator@test.local" },
  };
  vi.stubEnv("CONTENT_DIRECTORY", contentDirectory);
  vi.stubEnv("RECIPE_JOBS_DIR", jobs);
  auth.mockReset();
  auth.mockResolvedValue(null);
  await createRecipe(ctx, {
    name: "Pie",
    ingredients: [{ ingredient: "2 cups flour" }, { ingredient: "3 apples" }],
  });
  await createGroup(ctx, { name: "Week", kind: "meal-plan", items: [] });
});

afterEach(async () => {
  await closeCachedEnvironments();
  vi.unstubAllEnvs();
  await rm(contentDirectory, { recursive: true, force: true });
  await rm(jobs, { recursive: true, force: true });
});

describe("each change is made once, however often it is sent", () => {
  it("a recipe onto a list, even when its lines have been cleared since", async () => {
    const change = { id: id(), change: pieOn("main", "Main list") };
    expect(await send(change)).toEqual([
      {
        id: change.id,
        state: "done",
        said: "Pie is on Main list.",
        href: "/shopping",
      },
    ]);
    const texts = async () =>
      (await readShoppingItems(ctx)).map(({ text, scale }) => [text, scale]);
    const lines = [
      ["2 cups flour", "2"],
      ["3 apples", "2"],
    ];
    expect(await texts()).toEqual(lines);
    const before = (await subjects()).length;
    expect((await send(change))[0].state).toBe("done");
    expect(await texts()).toEqual(lines);

    /* A recipe with a line more since: still the same add. */
    await updateRecipe(ctx, "pie", {
      ingredients: [
        { ingredient: "2 cups flour" },
        { ingredient: "3 apples" },
        { ingredient: "1 egg" },
      ],
    });
    await send(change);
    expect(await texts()).toEqual(lines);
    await clearShopping(ctx, { scope: "all" });
    await send(change);
    expect(await texts()).toEqual([]);
    expect((await subjects()).length).toBe(before + 2);

    /* Asked for again is another lot of cooking. */
    await send({ ...change, id: id() });
    expect(await texts()).toHaveLength(3);
  });

  it("lines worked out on a page onto a list", async () => {
    const change = {
      id: id(),
      change: {
        kind: "list",
        list: "main",
        listName: "Main list",
        name: "Drinks for a party",
        items: ["2 bottles gin", "12 limes"],
      } satisfies AwayChange,
    };
    const done = {
      id: change.id,
      state: "done",
      said: "Drinks for a party: 2 things are on Main list.",
      href: "/shopping",
    };
    expect(await send(change)).toEqual([done]);
    expect(await send(change)).toEqual([done]);
    expect((await readShoppingItems(ctx)).map(({ text }) => text)).toEqual([
      "2 bottles gin",
      "12 limes",
    ]);
    await clearShopping(ctx, { scope: "all" });
    await send(change);
    expect(await readShoppingItems(ctx)).toEqual([]);
  });

  it("a dish made, even when the entry has been taken out since", async () => {
    const change = { id: id(), change: madePie };
    await send(change);
    await send(change, change);
    const log = await readCookedLog(ctx);
    expect(log).toEqual([
      {
        id: change.id,
        recipe: "pie",
        name: "Pie",
        date: "2026-12-24",
        note: "Less sugar",
        minutes: 80,
      },
    ]);
    await removeCooked(ctx, change.id);
    expect((await send(change))[0].state).toBe("done");
    expect(await readCookedLog(ctx)).toEqual([]);
  });

  it("a dish made that went onto its plan's tick, with only its time", async () => {
    const ticked = await tickCooked(ctx, {
      recipe: "pie",
      plan: "week",
      row: "a",
      date: "2026-12-24",
    });
    const { note: _note, ...timed } = madePie;
    void _note;
    const change = { id: id(), change: timed };
    await send(change);
    expect((await send(change))[0].state).toBe("done");
    expect(await readCookedLog(ctx)).toEqual([
      expect.objectContaining({ id: ticked.id, plan: "week", minutes: 80 }),
    ]);
  });

  it("a dish made whose note is on that day's entry already", async () => {
    await addCooked(ctx, {
      recipe: "pie",
      date: "2026-12-24",
      note: "Less sugar",
    });
    expect((await send({ id: id(), change: madePie }))[0].state).toBe("done");
    expect(await readCookedLog(ctx)).toHaveLength(1);
  });

  it("a recipe onto a plan, sent twice at once", async () => {
    const change = { id: id(), change: pieIn("week") };
    const [[first], [second]] = await Promise.all([send(change), send(change)]);
    expect([first, second]).toMatchObject([
      { state: "done", said: "Pie is in Week.", href: "/group/week" },
      { state: "done", said: "Pie is already in Week." },
    ]);
    expect((await getGroup(ctx, "week")).items).toHaveLength(1);
  });

  it("a shared link, which goes to the link importer with no model", async () => {
    const change = {
      id: id(),
      change: {
        kind: "share" as const,
        text: "Look! https://cook.invalid/katsudon.",
      },
    };
    const [first] = await send(change);
    const [second] = await send(change);
    const batches = await listLinkBatches(jobs, contentDirectory);
    expect(batches).toHaveLength(1);
    expect(batches[0]).toMatchObject({
      llm: "off",
      items: [{ url: "https://cook.invalid/katsudon" }],
    });
    expect(first).toEqual({
      id: change.id,
      state: "done",
      said: "The link you shared from cook.invalid is being imported.",
      href: `/import/batch/${batches[0].id}`,
    });
    expect(second).toEqual(first);
  });
});

describe("what only the owner sees, each once (`changeOnce`)", () => {
  const today = new Date().toISOString().slice(0, 10);
  const put = (entry: object = {}): AwayChange => ({
    kind: "leftover",
    name: "Pie",
    act: {
      act: "put",
      entry: {
        recipe: "pie",
        made: today,
        place: "fridge",
        portions: 3,
        ...entry,
      },
    },
  });
  const one = async () => (await readLeftovers(ctx))[0];

  it("leftovers put away, and a portion eaten, sent again after more was eaten", async () => {
    const away = { id: id(), change: put() };
    expect(await send(away)).toMatchObject([
      { state: "done", said: "Pie is in the fridge.", href: "/leftovers" },
    ]);
    expect(await one()).toMatchObject({ id: away.id, recipe: "pie" });
    const ate = {
      id: id(),
      change: {
        kind: "leftover",
        name: "Pie",
        act: { act: "ate", id: away.id, all: false },
      } as AwayChange,
    };
    expect(await send(ate)).toMatchObject([{ said: "Pie: 2 portions left." }]);
    /* The answers were lost: neither undoes nor repeats what happened. */
    expect(await send(away, ate)).toMatchObject([
      { state: "done" },
      { state: "done" },
    ]);
    expect((await one()).portions).toBe(2);
    await eatLeftover(ctx, away.id, "all");
    await send(away, ate);
    expect(await readLeftovers(ctx)).toEqual([]);
  });

  it("the page's own press, whose answer was lost and which was then kept", async () => {
    auth.mockResolvedValue({ user: { email: "curator@test.local" } });
    const change = put();
    const kept = { id: id(), change };
    const { putAwayLeftover } =
      await import("../websites/recipe-website/editor/controller/actions/leftovers");
    const entry = (change as { act: { entry: never } }).act.entry;
    expect(await putAwayLeftover(entry, kept.id)).toEqual({ ok: true });
    await send(kept);
    expect(await readLeftovers(ctx)).toHaveLength(1);
  });

  it("follows a renamed recipe, and keeps the food of a deleted one", async () => {
    await updateRecipe(ctx, "pie", { slug: "apple-pie", name: "Apple Pie" });
    await send({ id: id(), change: put() });
    expect(await one()).toMatchObject({
      recipe: "apple-pie",
      name: "Apple Pie",
    });
    await eatLeftover(ctx, (await one()).id, "all");
    await deleteRecipe(ctx, "apple-pie");
    await send({ id: id(), change: put() });
    expect(await one()).toMatchObject({ name: "Pie" });
  });

  it("says so, and is done, when the dish has gone at home", async () => {
    expect(
      await send({
        id: id(),
        change: {
          kind: "leftover",
          name: "Pie",
          act: { act: "ate", id: id(), all: true },
        },
      }),
    ).toMatchObject([
      { state: "done", said: "Pie was gone from your leftovers already." },
    ]);
  });

  it("refuses leftovers that make no sense, with why", async () => {
    expect(
      await send({ id: id(), change: put({ portions: 0 }) }),
    ).toMatchObject([{ state: "refused", why: "Portions are at least 1" }]);
  });

  it("the saved list, never taking off what was bought again since", async () => {
    await patchInventory(ctx, { add: ["gin", "cream"] });
    const change: AwayChange = {
      kind: "shelf",
      add: ["limes"],
      remove: ["cream"],
    };
    const kept = { id: id(), change };
    expect(await send(kept)).toMatchObject([
      { said: "Limes on, cream off your saved list.", href: "/make" },
    ]);
    await patchInventory(ctx, { add: ["cream"], remove: ["limes"] });
    await send(kept);
    expect((await readInventory(ctx)).items).toEqual(["cream", "gin"]);
    await send({
      id: id(),
      change: { kind: "shelf", day: { item: "gin", day: "2026-12-01" } },
    });
    expect((await readInventoryDays(ctx)).gin).toBe("2026-12-01");
  });

  it("a diary entry put right, then left alone", async () => {
    const { id: entry } = await addCooked(ctx, {
      recipe: "pie",
      date: "2026-12-24",
      note: "Too sweet",
    });
    const fix = {
      id: id(),
      change: {
        kind: "diary",
        entry,
        recipe: "pie",
        name: "Pie",
        date: "2026-12-23",
        note: "Less sugar",
      } as AwayChange,
    };
    await send(fix);
    expect(await readCookedLog(ctx)).toMatchObject([
      { date: "2026-12-23", note: "Less sugar" },
    ]);
    await updateCooked(ctx, entry, { date: "2026-12-23", note: "No sugar" });
    await send(fix);
    expect((await readCookedLog(ctx))[0].note).toBe("No sugar");
    await send({
      id: id(),
      change: { ...fix.change, remove: true } as AwayChange,
    });
    expect(await readCookedLog(ctx)).toEqual([]);
  });
});

describe("a clash loses nothing", () => {
  it("a deleted list gives way to the main one, and says so", async () => {
    const { list } = await createShoppingList(ctx, { name: "Party" });
    const change = { id: id(), change: pieOn(list.id, "Party") };
    await editShoppingList(ctx, { id: list.id, archived: true });
    expect(await send(change)).toMatchObject([
      {
        state: "done",
        said: 'Pie went on Main list, since "Party" has been deleted.',
      },
    ]);
    expect(await readShoppingItems(ctx)).toHaveLength(2);
  });

  it("follows a recipe and a plan renamed since", async () => {
    await updateRecipe(ctx, "pie", { name: "Apple Pie", slug: "apple-pie" });
    await updateGroup(ctx, "week", { name: "This week", slug: "this-week" });
    const results = await send(
      { id: id(), change: pieIn("week") },
      { id: id(), change: madePie },
    );
    expect(results).toMatchObject([
      { said: "Apple Pie is in This week.", href: "/group/this-week" },
      {
        said: "Apple Pie is logged for Dec 24, 2026.",
        href: "/recipe/apple-pie",
      },
    ]);
  });

  it("refuses what is gone with why, and still makes the rest", async () => {
    const kept = id();
    await deleteGroup(ctx, "week");
    expect(
      await send(
        { id: id(), change: pieIn("week") },
        { id: id(), change: { kind: "share", text: "Grandma's soup" } },
        {
          id: id(),
          change: {
            kind: "share",
            url: "https://cook.example/list#t=Cabin&i=4+lemons&n=1",
          },
        },
        { id: id(), change: { ...madePie, date: "yesterday" } },
        { id: id(), change: { kind: "bake" } as unknown as AwayChange },
        { id: kept, change: pieOn("main", "Main list") },
      ),
    ).toMatchObject([
      { state: "refused", why: "The plan has been deleted." },
      { state: "refused", why: "There is no link in it to import." },
      {
        state: "refused",
        why: expect.stringContaining("a shopping list. Open it"),
      },
      { state: "refused", why: "A date is YYYY-MM-DD" },
      { state: "refused", why: "This can't be read." },
      { state: "done" },
    ]);
    await deleteRecipe(ctx, "pie");
    expect(await send({ id: id(), change: madePie })).toMatchObject([
      { state: "refused", why: "The recipe has been deleted." },
    ]);
  });

  it("asks to be sent again while the content repository can't be written", async () => {
    await writeFile(
      join(contentDirectory, ".git", "MERGE_HEAD"),
      `${await git.revparse(["HEAD"])}\n`,
    );
    const change = { id: id(), change: madePie };
    expect(await send(change)).toEqual([{ id: change.id, state: "later" }]);
    await rm(join(contentDirectory, ".git", "MERGE_HEAD"));
    expect(await send(change)).toMatchObject([{ state: "done" }]);
  });
});

describe("POST /api/outbox", () => {
  const post = (headers: Record<string, string>, body: unknown) =>
    route.POST(
      new Request("http://editor/api/outbox", {
        method: "POST",
        headers: { "content-type": "application/json", ...headers },
        body: JSON.stringify(body),
      }),
    );

  it("is for whoever made the changes, signed in", async () => {
    const changes = [{ id: id(), change: madePie }];
    expect((await post({}, { changes })).status).toBe(401);

    const email = "admin@nextmail.com";
    await writeUser(contentDirectory, { email, password: "hashed" });
    const mint = (scope: "read" | "write") =>
      addTokenToUser(contentDirectory, email, scope, { scope });
    const read = { authorization: `Bearer ${await mint("read")}` };
    expect((await post(read, { changes })).status).toBe(403);

    auth.mockResolvedValue({ user: { id: "user-b", email } });
    const as = async (user: string) =>
      post(
        {
          authorization: `Bearer ${await mint("write")}`,
          "x-shopping-owner": sessionKeyOf(user),
        },
        { changes },
      );
    const refused = await as("user-a");
    expect(refused.status).toBe(409);
    expect((await refused.json()).error.code).toBe("owner");
    await expect(readdir(join(contentDirectory, "cooked"))).rejects.toThrow();

    const made = await as("user-b");
    expect(made.status).toBe(200);
    expect((await made.json()).results).toMatchObject([{ state: "done" }]);
  });
});
