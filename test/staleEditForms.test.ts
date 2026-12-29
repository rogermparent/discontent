// @vitest-environment node
//
// The portfolio's and the resume builder's edit forms, left open while
// something else changes the item: the save is refused, the form is told the
// newer version, and sending that one saves. And the recipe editor's rebuild
// actions, which are public POSTs, for nobody signed in.

import { mkdtemp, outputJson, pathExists, readJson, rm } from "fs-extra";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { contentVersion } from "@discontent/cms/content/contentVersion";
import { BASE_VERSION_FIELD } from "@discontent/cms/forms/formState";
import { closeCachedEnvironments } from "@discontent/cms/lmdb/environmentCache";
import { updatePage } from "../websites/portfolio/editor/controller/actions/pages";
import { updateProject } from "../websites/portfolio/editor/controller/actions/projects";
import {
  rebuildAllIndexes,
  rebuildRecipeIndex,
} from "../websites/recipe-website/editor/controller/actions";
import { rebuildFeaturedRecipeIndex } from "../websites/recipe-website/editor/controller/actions/featuredRecipes";
import { rebuildGroupIndex } from "../websites/recipe-website/editor/controller/actions/groups";
import { rebuildTermIndex } from "../websites/recipe-website/editor/controller/actions/tagTerms";
import updateResume from "../websites/resume-builder/src/controller/actions/update";
import { auth } from "./stub_auth.js";
import { redirects, resetRedirects } from "./stub_navigation.js";

let contentDirectory: string;

beforeEach(async () => {
  contentDirectory = await mkdtemp(join(tmpdir(), "stale-forms-"));
  vi.stubEnv("CONTENT_DIRECTORY", contentDirectory);
  vi.mocked(auth).mockResolvedValue({ user: { email: "a@example.com" } });
  resetRedirects();
});

afterEach(async () => {
  await closeCachedEnvironments();
  vi.mocked(auth).mockReset();
  vi.unstubAllEnvs();
  await rm(contentDirectory, { recursive: true, force: true });
});

type Answer = { message: string; changed?: { version: string } };
type Update = (
  date: number,
  slug: string,
  state: never,
  formData: FormData,
) => Promise<Answer>;

/** Each form, its file, and a record it can be opened on. */
const FORMS = [
  {
    kind: "resume",
    file: "resumes/data/it/resume.json",
    update: updateResume as unknown as Update,
    record: { company: "Acme", job: "Engineer", name: "Jane", date: 1 },
    typed: { company: "Acme", job: "Engineer", name: "Typed" },
  },
  {
    kind: "page",
    file: "pages/data/it/page.json",
    update: updatePage as unknown as Update,
    record: { name: "About", content: "Old", date: 1 },
    typed: { name: "Typed", content: "Old" },
  },
  {
    kind: "project",
    file: "projects/data/it/project.json",
    update: updateProject as unknown as Update,
    record: { name: "Notes", content: "Old", date: 1 },
    typed: { name: "Typed", content: "Old" },
  },
];

describe.each(FORMS)("the $kind form", ({ file, update, record, typed }) => {
  const path = () => join(contentDirectory, file);
  const submit = (version?: string) => {
    const form = new FormData();
    for (const [name, value] of Object.entries(typed)) form.set(name, value);
    if (version !== undefined) form.set(BASE_VERSION_FIELD, version);
    return update(1, "it", { message: "", errors: {} } as never, form);
  };

  it("saves over the version it was opened on", async () => {
    await outputJson(path(), record);
    await submit(contentVersion(record));
    expect((await readJson(path())).name).toBe("Typed");
    expect(redirects).toHaveLength(1);
  });

  it("refuses to save over a newer one, then does when told to", async () => {
    const newer = { ...record, name: "Changed by a tool" };
    await outputJson(path(), newer);

    const refused = await submit(contentVersion(record));
    expect(refused.message).toMatch(/changed since you opened it/);
    expect(refused.changed?.version).toBe(contentVersion(newer));
    expect(await readJson(path())).toEqual(newer);
    expect(redirects).toEqual([]);

    await submit(refused.changed?.version);
    expect((await readJson(path())).name).toBe("Typed");
  });

  it("does not bring back one that was deleted", async () => {
    const gone = await submit(contentVersion(record));
    expect(gone.message).toMatch(/was deleted/);
    expect(await pathExists(path())).toBe(false);
  });

  it("is written as before by a form that sends no version", async () => {
    await outputJson(path(), record);
    await submit();
    expect((await readJson(path())).name).toBe("Typed");
  });
});

describe("the recipe editor's rebuilds", () => {
  it.each([
    ["recipes", rebuildRecipeIndex],
    ["featured recipes", rebuildFeaturedRecipeIndex],
    ["groups", rebuildGroupIndex],
    ["tags", rebuildTermIndex],
  ])("do nothing for %s with nobody signed in", async (_name, rebuild) => {
    vi.mocked(auth).mockResolvedValue(null);
    await rebuild();
    expect(await pathExists(join(contentDirectory, "recipes"))).toBe(false);
    expect(await pathExists(join(contentDirectory, "featured-recipes"))).toBe(
      false,
    );
    expect(await pathExists(join(contentDirectory, "groups"))).toBe(false);
    expect(await pathExists(join(contentDirectory, "taxonomies"))).toBe(false);
  });

  it("refuses to rebuild everything", async () => {
    vi.mocked(auth).mockResolvedValue(null);
    await expect(rebuildAllIndexes()).rejects.toThrow(
      "Authentication required",
    );
  });
});
