// @vitest-environment node
//
// What only the owner sees, for their own device (`src/away/mine.ts`): who it
// is answered to, and that the page made of it with changes waiting is what the
// editor will have once they are made.

import { mkdtemp, rm } from "fs-extra";
import { tmpdir } from "os";
import { join } from "path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { simpleGit } from "simple-git";
import { shelfAfter } from "recipe-website-common/util/shelfAfter";
import { withLeftoverActs } from "recipe-website-common/util/leftovers";
import type { LeftoverAct } from "recipe-website-common/util/leftovers";
import { ulid } from "@discontent/cms/util/ulid";

import { auth } from "./stub_auth.js";
import { addBook } from "../websites/recipe-website/editor/controller/books/store";
import type { CurationContext } from "../websites/recipe-website/editor/controller/curation/context";
import {
  patchInventory,
  readInventory,
  readInventoryDays,
} from "../websites/recipe-website/editor/controller/curation/inventory";
import {
  actOnLeftovers,
  readLeftovers,
} from "../websites/recipe-website/editor/controller/curation/leftovers";

const directory = vi.hoisted(() => ({ content: "" }));
vi.mock("@discontent/cms/fs/getContentDirectory", () => ({
  getContentDirectory: () => directory.content,
}));
vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("not found");
  },
}));
const { GET } =
  await import("../websites/recipe-website/editor/src/app/(recipes)/library/mine/route");

let ctx: CurationContext;
const get = (headers: Record<string, string> = {}) =>
  GET(new Request("http://editor.test/library/mine", { headers }));

beforeEach(async () => {
  directory.content = await mkdtemp(join(tmpdir(), "mine-"));
  const git = simpleGit({ baseDir: directory.content });
  await git.init();
  await git.addConfig("user.email", "curator@test.local");
  await git.addConfig("user.name", "Test Curator");
  await git.addConfig("commit.gpgsign", "false");
  ctx = { contentDirectory: directory.content };
  auth.mockReset();
  auth.mockResolvedValue({ user: { email: "curator@test.local" } });
});
afterEach(async () => {
  await rm(directory.content, { recursive: true });
});

describe("GET /library/mine", () => {
  it("is not there for anyone not signed in", async () => {
    auth.mockResolvedValue(null);
    await expect(get()).rejects.toThrow("not found");
  });

  it("is the owner's, kept by no cache, and not sent twice unchanged", async () => {
    await addBook(ctx, { title: "Made Up" });
    await patchInventory(ctx, { add: ["gin"] });
    const first = await get();
    expect(first.headers.get("cache-control")).toBe("private, no-store");
    expect(await first.json()).toMatchObject({
      format: 1,
      leftovers: [],
      cooked: [],
      books: [{ title: "Made Up" }],
      onHand: { items: ["gin"], missing: false },
    });
    const have = { "x-mine-have": first.headers.get("x-mine-version")! };
    expect((await get(have)).status).toBe(204);
    await patchInventory(ctx, { add: ["lime"] });
    expect((await get(have)).status).toBe(200);
  });
});

describe("the page with changes waiting is what the editor will have", () => {
  it("of the saved list", async () => {
    await patchInventory(ctx, { add: ["Gin", "cream", "beans"] });
    const before = {
      items: (await readInventory(ctx)).items,
      since: await readInventoryDays(ctx),
    };
    const patch = { add: ["Limes", "gin", "apples"], remove: ["any bean"] };
    const today = Object.values(before.since)[0];
    const after = shelfAfter(before, patch, today);
    await patchInventory(ctx, patch);
    expect(after).toEqual({
      items: (await readInventory(ctx)).items,
      since: await readInventoryDays(ctx),
    });
  });

  it("of the leftovers", async () => {
    const day = "2026-12-20";
    const ids = [1, 2, 3].map(() => ulid().toLowerCase());
    const put = (portions: number, eatBy?: string): LeftoverAct => ({
      act: "put",
      entry: {
        name: "Dal",
        made: day,
        place: "fridge",
        portions,
        ...(eatBy ? { eatBy } : {}),
      },
    });
    const acts: { id: string; act: LeftoverAct }[] = [
      { id: ids[0], act: put(3) },
      { id: ids[1], act: put(2, "2026-12-30") },
      { id: ids[2], act: put(1) },
      { id: "", act: { act: "ate", id: ids[0], all: false } },
      { id: "", act: { act: "ate", id: ids[2], all: false } },
      {
        id: "",
        act: { act: "move", id: ids[1], place: "freezer", day: "2026-12-22" },
      },
      {
        id: "",
        act: { act: "move", id: ids[1], place: "fridge", day: "2026-12-24" },
      },
      { id: "", act: { act: "change", id: ids[1], made: "2026-12-25" } },
      { id: "", act: { act: "change", id: ids[0], eatBy: "2026-12-29" } },
    ];
    for (const { id, act } of acts) await actOnLeftovers(ctx, act, id);
    const byId = (a: { id: string }, b: { id: string }) =>
      a.id < b.id ? -1 : 1;
    expect(
      withLeftoverActs(
        [],
        acts.map((each) => ({ ...each, name: "Dal" })),
      ).sort(byId),
    ).toEqual((await readLeftovers(ctx)).sort(byId));
  });
});
