// @vitest-environment node
//
// R42: a plan saved at an address that is taken is refused with a free one to
// offer, by the plan form's own actions over a scratch content directory.

import { mkdtemp, rm } from "fs-extra";
import { tmpdir } from "os";
import { join } from "path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { closeCachedEnvironments } from "@discontent/cms/lmdb/environmentCache";
import { copySlugs, freeSlug } from "recipe-website-common/util/copySlugs";
import type { CurationContext } from "../websites/recipe-website/editor/controller/curation/context";
import * as groups from "../websites/recipe-website/editor/controller/curation/groups";
import { createRecipe } from "../websites/recipe-website/editor/controller/curation/recipes";

vi.mock("next/cache", () => ({
  revalidatePath: () => {},
  revalidateTag: () => {},
  updateTag: () => {},
  unstable_cache: (run: unknown) => run,
}));
vi.mock("recipe-editor/controller/actions/shared", () => ({
  authenticateUser: async () => "cook@test.local",
}));
const { createGroup, updateGroup } =
  await import("../websites/recipe-website/editor/controller/actions/groups");

let ctx: CurationContext;
let dates: Record<string, number>;

/** A plan form, sent. */
function form(name: string, slug = ""): FormData {
  const data = new FormData();
  data.set("name", name);
  data.set("slug", slug);
  data.set("kind", "meal-plan");
  data.set("items[0].recipe", "stew");
  return data;
}

async function plan(name: string) {
  const made = await groups.createGroup(ctx, {
    name,
    kind: "meal-plan",
    items: [{ recipe: "stew" }],
  });
  dates[made.slug] = made.date;
}

beforeEach(async () => {
  const contentDirectory = await mkdtemp(join(tmpdir(), "free-address-"));
  vi.stubEnv("CONTENT_DIRECTORY", contentDirectory);
  ctx = { contentDirectory };
  dates = {};
  await createRecipe(ctx, { name: "Stew" });
  await plan("Cookout");
});

afterEach(async () => {
  vi.unstubAllEnvs();
  await closeCachedEnvironments();
  await rm(ctx.contentDirectory, { recursive: true, force: true });
});

describe("the addresses to try", () => {
  const free = (slug: string, ...taken: string[]) =>
    freeSlug(slug, (one) => taken.includes(one));

  it("counts on from a copy, and leaves a number that is part of the name", () => {
    expect(free("cookout", "cookout")).toBe("cookout-2");
    expect(free("cookout", "cookout", "cookout-2")).toBe("cookout-3");
    expect(free("cookout-2", "cookout", "cookout-2")).toBe("cookout-3");
    expect(free("week-of-may-4", "week-of-may-4")).toBe("week-of-may-4-2");
    expect(free("easter-2026", "easter-2026", "easter")).toBe("easter-2026-2");
  });

  it("gives up after a hundred", () => {
    expect([...copySlugs("x", false)]).toHaveLength(100);
    expect(freeSlug("x", () => true)).toBeUndefined();
  });
});

describe("a plan form's save at a taken address", () => {
  it("offers the next free one for a new plan, and writes nothing", async () => {
    await plan("Cookout 2");
    expect(await createGroup(null, form("Cookout"))).toMatchObject({
      message: 'A plan with the address "cookout" already exists.',
      slugConflict: "cookout",
      freeSlug: "cookout-3",
    });
    expect(await groups.groupStoredAt(ctx, "cookout-3")).toBe(false);
  });

  it("offers one for a rename onto another plan", async () => {
    await plan("Picnic");
    const answer = await updateGroup(
      dates.picnic,
      "picnic",
      null,
      form("Picnic", "cookout"),
    );
    expect(answer).toMatchObject({
      message: 'A plan with the address "cookout" already exists.',
      freeSlug: "cookout-2",
    });
    /* Both are where they were. */
    expect((await groups.getGroup(ctx, "cookout")).group.name).toBe("Cookout");
    expect((await groups.getGroup(ctx, "picnic")).group.name).toBe("Picnic");
  });

  it("passes over an address old links still use, but not the plan's own", async () => {
    await plan("Cookout 2");
    await groups.updateGroup(ctx, "cookout-2", { slug: "campfire" });
    expect(await groups.freeGroupSlug(ctx, "cookout")).toBe("cookout-3");
    expect(await groups.freeGroupSlug(ctx, "cookout", "campfire")).toBe(
      "cookout-2",
    );
    /* A new plan at the old address is refused with a free one too. */
    expect(await createGroup(null, form("Cookout 2"))).toMatchObject({
      slugConflict: "cookout-2",
      formerSlugOf: "campfire",
      freeSlug: "cookout-3",
    });
  });
});
