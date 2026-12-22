/*
 * The CLI as a child process, for `cliJson.test.ts` and `cliImport.test.ts`
 * (one file until 66t1 split it). Each file seeds its own repository in its
 * `beforeAll`, so the two run in parallel workers without sharing state.
 */
import { execa } from "execa";
import { mkdtemp, writeFile } from "fs-extra";
import { tmpdir } from "os";
import { dirname, join } from "path";
import { simpleGit } from "simple-git";
import { fileURLToPath } from "url";

import { createContent } from "@discontent/cms/content/createContent";
import { derivedContentPaths } from "@discontent/cms/content/derivedPaths";
import { closeCachedEnvironments } from "@discontent/cms/lmdb/environmentCache";

import { recipeContentTypes } from "../websites/recipe-website/editor/controller/contentTypes";

import { groupContentConfig } from "../websites/recipe-website/common/controller/groupContentConfig";
import { recipeContentConfig } from "../websites/recipe-website/common/controller/recipeContentConfig";
import type {
  Group,
  GroupEntryKey,
  GroupEntryValue,
  Recipe,
  RecipeEntryKey,
  RecipeEntryValue,
} from "../websites/recipe-website/common/controller/types";

export const EDITOR_DIR = join(
  dirname(fileURLToPath(import.meta.url)),
  "../websites/recipe-website/editor",
);

export const TIMEOUT = 30_000;

/** A content repository with one recipe and one meal plan, committed. */
export async function createCliContent(): Promise<string> {
  const contentDirectory = await mkdtemp(join(tmpdir(), "cli-json-"));
  /*
   * A repository, unlike every other content test's tmpdir (23d). The identity
   * and the `.gitignore` land before the first `createContent` below, because
   * that call commits and would otherwise either demand a committer or sweep
   * the LMDB files into the initial commit (T49).
   */
  const repo = simpleGit({ baseDir: contentDirectory });
  await repo.init();
  await repo.addConfig("user.email", "curator@test.local");
  await repo.addConfig("user.name", "Test Curator");
  await repo.addConfig("commit.gpgsign", "false");
  await writeFile(
    join(contentDirectory, ".gitignore"),
    derivedContentPaths(recipeContentTypes),
  );
  await repo.add(".");
  await repo.commit("Initial commit");
  await createContent<Recipe, RecipeEntryValue, RecipeEntryKey>({
    config: recipeContentConfig,
    slug: "first-recipe",
    data: { name: "First Recipe", date: Date.UTC(2026, 0, 2) },
    contentDirectory,
  });
  await createContent<Group, GroupEntryValue, GroupEntryKey>({
    config: groupContentConfig,
    slug: "week-one",
    data: {
      name: "Week One",
      date: Date.UTC(2026, 0, 3),
      kind: "meal-plan",
      items: [{ recipe: "first-recipe", label: "Mon · Dinner" }],
    },
    contentDirectory,
  });
  /*
   * Before any child runs. The environments this process opened are mapped
   * files, and the child is about to open the same ones (T16).
   */
  await closeCachedEnvironments();
  return contentDirectory;
}

/** `run(args, env?, input?)`: the CLI against the directory `directory()` names. */
export function cliRunner(directory: () => string) {
  return function run(
    args: string[],
    env: NodeJS.ProcessEnv = {},
    input?: string,
  ) {
    return execa(
      "pnpm",
      ["exec", "tsx", "cli/index.ts", ...args, "--content-dir", directory()],
      {
        cwd: EDITOR_DIR,
        reject: false,
        ...(input !== undefined ? { input } : {}),
        /*
         * `CONTENT_DIRECTORY` unset, so a bug in `--content-dir` resolution
         * cannot be masked by the ambient environment the runner inherited —
         * and no local model (36b) unless a test names one.
         */
        env: {
          ...process.env,
          CONTENT_DIRECTORY: undefined,
          RECIPE_LLM_URL: undefined,
          RECIPE_LLM_MODEL: undefined,
          RECIPE_LLM_API: undefined,
          RECIPE_LLM_API_KEY: undefined,
          RECIPE_LLM_VISION_MODEL: undefined,
          RECIPE_LLM_USES: undefined,
          ...env,
        },
      },
    );
  };
}
