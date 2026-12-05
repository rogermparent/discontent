// @vitest-environment node
//
// Epic 58, 58b: `POST /api/recipe/<slug>/nutrition` through the route
// itself, auth for real (tokens minted per test), and `recipes nutrition`'s
// JSON and text. The model step is a stand-in (`runSpec` and
// `editModelFor` mocked) — never a real model. Pinned: the label is
// read-scoped; asking the model needs a write token (it spends a model's
// time or money); the model's values come back as `suggested`, with the
// label as it would read with them (≈), and nothing is ever written — the
// edit page's Keep and "Save to the bank" are the only way in (D12).

import { mkdtemp, rm, writeFile } from "fs-extra";
import { tmpdir } from "os";
import { join } from "path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import simpleGit, { type SimpleGit } from "simple-git";
import { derivedContentPaths } from "@discontent/cms/content/derivedPaths";
import { closeCachedEnvironments } from "@discontent/cms/lmdb/environmentCache";

const { runSpec } = vi.hoisted(() => ({ runSpec: vi.fn() }));
vi.mock(
  "../websites/recipe-website/editor/controller/jobs/kinds",
  async (original) => ({
    ...(await original<object>()),
    runSpec,
  }),
);
/* 61b: the model is checked on the registry before the job (none set up
 * in the suite), so the check stands in too. */
const { taskModelProblem } = vi.hoisted(() => ({
  taskModelProblem: vi.fn((): string | undefined => undefined),
}));
vi.mock(
  "../websites/recipe-website/editor/controller/llm/taskModel",
  async (original) => ({
    ...(await original<object>()),
    taskModelProblem,
  }),
);
vi.mock(
  "../websites/recipe-website/editor/controller/llm/askEdit",
  async (original) => ({
    ...(await original<object>()),
    editModelFor: () => ({
      backend: "local",
      config: { url: "http://127.0.0.1:1", model: "stand-in", api: "ollama" },
      label: "stand-in (local)",
    }),
  }),
);

import { auth } from "./stub_auth.js";
import {
  addTokenToUser,
  writeUser,
} from "../websites/recipe-website/editor/src/users";
import { recipeContentTypes } from "../websites/recipe-website/editor/controller/contentTypes";
import { createRecipe } from "../websites/recipe-website/editor/controller/curation/recipes";
import {
  nutritionForRecipe,
  type NutritionRecipeResult,
} from "../websites/recipe-website/editor/controller/curation/nutritionRecipe";
import { nutritionCommand } from "../websites/recipe-website/editor/cli/commands/nutrition";

const { POST: nutritionRoute } =
  await import("../websites/recipe-website/editor/src/app/api/recipe/[slug]/nutrition/route");

const EDITOR = "admin@nextmail.com";
const SLUG = "gochujang-eggs";
const AUTHOR = { name: "Test Curator", email: "curator@test.local" };

const GOCHUJANG = {
  kcal: 195,
  fat: 1.6,
  satFat: 0.3,
  cholesterol: 0,
  sodium: 2400,
  carbs: 43,
  fiber: 2,
  sugars: 21,
  protein: 4.4,
  potassium: 300,
  calcium: 30,
  iron: 2,
};

let contentDirectory: string;
let git: SimpleGit;

async function mint(scope: "read" | "write"): Promise<string> {
  await writeUser(contentDirectory, { email: EDITOR, password: "hashed" });
  return addTokenToUser(contentDirectory, EDITOR, `nutrition-${scope}`, {
    scope,
  });
}

function post(body: unknown, token: string) {
  return nutritionRoute(
    new Request(`http://editor/api/recipe/${SLUG}/nutrition`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(body),
    }),
    { params: Promise.resolve({ slug: SLUG }) },
  );
}

const commits = async () => (await git.log()).all.length;

beforeEach(async () => {
  contentDirectory = await mkdtemp(join(tmpdir(), "nutrition-route-"));
  git = simpleGit({ baseDir: contentDirectory });
  await git.init();
  await git.addConfig("user.email", AUTHOR.email);
  await git.addConfig("user.name", AUTHOR.name);
  await git.addConfig("commit.gpgsign", "false");
  await writeFile(
    join(contentDirectory, ".gitignore"),
    derivedContentPaths(recipeContentTypes),
  );
  await git.add(".");
  await git.commit("Initial commit");
  vi.stubEnv("CONTENT_DIRECTORY", contentDirectory);
  auth.mockReset();
  auth.mockResolvedValue(null);
  runSpec.mockReset();
  runSpec.mockImplementation(async (spec: { asks: { key: string }[] }) => ({
    answers: spec.asks.map((ask) =>
      ask.key === "gochujang"
        ? { key: ask.key, per100g: GOCHUJANG, why: "like miso" }
        : { key: ask.key, problem: "no nutrients given" },
    ),
    model: "stand-in (local)",
    warnings: [],
    job: "job-1",
  }));
  await createRecipe(
    { contentDirectory, author: AUTHOR },
    {
      name: "Gochujang eggs",
      slug: SLUG,
      recipeYield: "2 servings",
      ingredients: ["4 eggs", "30 g gochujang", "salt to taste"],
    },
  );
});

afterEach(async () => {
  await closeCachedEnvironments();
  vi.unstubAllEnvs();
  await rm(contentDirectory, { recursive: true, force: true });
});

describe("POST /api/recipe/<slug>/nutrition", () => {
  it("gives a read token the label, and refuses it the model", async () => {
    const read = await mint("read");
    const response = await post({}, read);
    expect(response.status).toBe(200);
    const body = (await response.json()) as NutritionRecipeResult;
    expect(body).toMatchObject({
      slug: SLUG,
      name: "Gochujang eggs",
      written: false,
      suggested: [],
      missing: [{ key: "gochujang", need: "nutrients", lines: [2] }],
    });
    expect(body.label.servings).toEqual({
      count: 2,
      how: "2 servings",
      estimate: false,
    });
    expect(body.label.coverage.text).toBe("From 1 of 3 lines (86% by weight).");
    expect(body.label.rows[0]).toMatchObject({ key: "kcal", unit: "kcal" });

    const refused = await post({ model: true }, read);
    expect(refused.status).toBe(403);
    expect((await refused.json()).error.code).toBe("forbidden");
    expect(runSpec).not.toHaveBeenCalled();
  });

  it("answers the model's values as suggestions, with the label they'd make, and writes nothing", async () => {
    const write = await mint("write");
    const before = await commits();
    const response = await post({ model: true }, write);
    expect(response.status).toBe(200);
    const body = (await response.json()) as NutritionRecipeResult;
    expect(runSpec).toHaveBeenCalledTimes(1);
    expect(runSpec.mock.calls[0][0]).toMatchObject({
      kind: "nutrition",
      slug: SLUG,
      asks: [{ key: "gochujang", need: "nutrients" }],
    });
    /* 61b: no `model` named — the job reads Settings' default. */
    expect(runSpec.mock.calls[0][0]).not.toHaveProperty("model");
    expect(body).toMatchObject({
      written: false,
      suggested: [{ key: "gochujang", per100g: GOCHUJANG }],
      model: "stand-in (local)",
      job: "job-1",
    });
    expect(body.withSuggested?.modelEstimate).toBe(true);
    expect(body.withSuggested?.coverage.counted).toBe(2);
    expect(body.warnings.join(" ")).toMatch(/suggestions only/);
    /* No commit: the model's values reach the bank only from the edit page. */
    expect(await commits()).toBe(before);
  });

  /* 61b: `model` names Auto, Local or Claude; the job decides Auto. */
  it("passes a named model to the job, and refuses one it doesn't know", async () => {
    const write = await mint("write");
    const response = await post({ model: "claude" }, write);
    expect(response.status).toBe(200);
    expect(runSpec.mock.calls[0][0]).toMatchObject({
      kind: "nutrition",
      model: "claude",
    });
    expect(taskModelProblem).toHaveBeenCalledWith("nutrition", "claude");
    const refused = await post({ model: "gpt" }, write);
    expect(refused.status).toBe(400);
    expect(runSpec).toHaveBeenCalledTimes(1);
  });

  it("refuses a body it can't read", async () => {
    const write = await mint("write");
    const response = await post({ model: true, write: true }, write);
    expect(response.status).toBe(400);
  });
});

describe("recipes nutrition (the CLI)", () => {
  it("prints the label, what it counted and what the bank lacks", async () => {
    const result = await nutritionForRecipe(
      { contentDirectory, author: AUTHOR },
      SLUG,
    );
    const text = nutritionCommand.format(result);
    expect(text).toMatch(
      /^gochujang-eggs: Gochujang eggs\nper serving · 2 servings/,
    );
    expect(text).toMatch(/\n {2}Calories {2,}\d+ kcal\n/);
    expect(text).toMatch(/\n {4}Saturated fat {2,}[\d.]+ g\n/);
    expect(text).toContain(
      "From 1 of 3 lines (86% by weight). Not counted: 30 g gochujang (not in the bank), salt to taste.",
    );
    expect(text).toContain(
      "the bank lacks: gochujang (nutrients per 100 g; line 2)",
    );
    /* `--json` prints the result itself. */
    expect(JSON.parse(JSON.stringify(result))).toMatchObject({
      slug: SLUG,
      written: false,
    });
  });

  it("with --model, prints the suggestions and the label they'd make", async () => {
    const result = await nutritionForRecipe(
      { contentDirectory, author: AUTHOR },
      SLUG,
      { model: true },
      {
        askModel: async (asks) => ({
          answers: asks.map((ask) => ({
            key: ask.key,
            per100g: GOCHUJANG,
            why: "like miso",
          })),
          model: "stand-in (local)",
          warnings: [],
        }),
      },
    );
    const text = nutritionCommand.format(result);
    expect(text).toContain(
      "the model suggests (not written; keep them on the edit page, Add nutrition):",
    );
    expect(text).toContain(
      "  gochujang: 195 kcal, fat 1.6 g, carbohydrate 43 g, protein 4.4 g per 100 g (like miso)",
    );
    expect(text).toContain("with the model's values (≈, not saved):");
    expect(text).toMatch(/\n {2}Calories {2,}≈ \d+ kcal\n/);
  });
});
