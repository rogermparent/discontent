// @vitest-environment node
//
// 26b onward: the import tooling through real CLI processes. Split out of
// `cliJson.test.ts` (66t1), whose header says why these spawn the CLI and
// what that costs; the seeded repository and `run` are shared
// (`cliProcess.ts`).

import { mkdtemp, pathExists, readFile, rm, writeFile } from "fs-extra";
import { createServer, type Server } from "http";
import type { AddressInfo } from "net";
import { tmpdir } from "os";
import { join } from "path";
import { simpleGit } from "simple-git";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import {
  photoTranscripts,
  standInChat,
} from "../websites/recipe-website/editor/playwright/fixtures/llm/standInModel";

import { cliRunner, createCliContent, EDITOR_DIR, TIMEOUT } from "./cliProcess";

/** 38e: the Playwright fixture card and its transcript. */
const PHOTO_FIXTURES = join(EDITOR_DIR, "playwright/fixtures/photos");

let contentDirectory: string;

beforeAll(async () => {
  contentDirectory = await createCliContent();
});

afterAll(async () => {
  await rm(contentDirectory, { recursive: true, force: true });
});

const run = cliRunner(() => contentDirectory);

/*
 * 26b. The import tooling through real processes, against a static server
 * this test starts on 127.0.0.1 — `fetch` cannot be stubbed in a child, and
 * these must not touch the network.
 */
describe("import tooling as a process (26b)", () => {
  let server: Server;
  let origin: string;
  let scratch: string;

  beforeAll(async () => {
    scratch = await mkdtemp(join(tmpdir(), "cli-26b-"));
    server = createServer((request, response) => {
      const page = (body: string) => {
        response.writeHead(200, { "content-type": "text/html" });
        response.end(body);
      };
      switch (request.url) {
        case "/paper-plane.html":
          return page(
            [
              "<html><head>",
              "<title>Paper Plane | Test Bar</title>",
              `<script type="application/ld+json">${JSON.stringify({
                "@type": "Recipe",
                name: "Paper Plane",
                recipeIngredient: ["3/4 oz bourbon", "3/4 oz Aperol"],
                recipeInstructions: "Shake with ice. Strain into a coupe.",
                recipeYield: 1,
                image: [`${origin}/plane-225x225.png`, `${origin}/plane.png`],
              })}</script>`,
              "</head><body></body></html>",
            ].join(""),
          );
        /* 34f: a roundup of three cocktails, two of them new. */
        case "/bar-roundup.html":
          return page(
            [
              "<html><head><title>Bar Classics | Test Bar</title></head><body>",
              "<article><h1>Three Bar Classics</h1><div class='entry-content'>",
              ...[
                ["last-word", "The Last Word"],
                ["naked-and-famous", "Naked and Famous"],
                ["paper-plane", "Paper Plane"],
              ].map(
                ([slug, name]) =>
                  `<div><a href="${origin}/${slug}.html"><img src="${origin}/c/${slug}.jpg"></a><h2>${name}</h2></div>`,
              ),
              "</div></article></body></html>",
            ].join(""),
          );
        case "/last-word.html":
        case "/naked-and-famous.html":
          return page(
            `<html><head><script type="application/ld+json">${JSON.stringify({
              "@type": "Recipe",
              name:
                request.url === "/last-word.html"
                  ? "Last Word"
                  : "Naked and Famous",
              recipeIngredient: ["3/4 oz lime juice"],
              recipeInstructions: "Shake with ice.",
            })}</script></head><body></body></html>`,
          );
        /* 36b: an old post with no Recipe node, and a model to read it. */
        case "/old-scones.html":
          return page(
            [
              "<html><head><title>Old Scones</title></head><body><article>",
              "<h1>Old Scones</h1><h2>Ingredients</h2><ul>",
              "<li>2 cups flour</li><li>1/2 cup cold butter</li>",
              "<li>3/4 cup cream</li></ul><h2>Method</h2>",
              "<p>Rub in the butter, stir in the cream, bake.</p>",
              "</article></body></html>",
            ].join(""),
          );
        /* 36e: the stand-in model, which reads what it is sent. */
        case "/multi/api/chat": {
          const chunks: Buffer[] = [];
          request.on("data", (chunk: Buffer) => chunks.push(chunk));
          request.on("end", () => {
            response.writeHead(200, { "content-type": "application/json" });
            response.end(
              JSON.stringify(
                standInChat(JSON.parse(Buffer.concat(chunks).toString())),
              ),
            );
          });
          return;
        }
        /* 38e: the stand-in again, transcribing the fixture card by hash. */
        case "/photo/api/chat": {
          const chunks: Buffer[] = [];
          request.on("data", (chunk: Buffer) => chunks.push(chunk));
          request.on("end", async () => {
            const transcripts = await photoTranscripts(PHOTO_FIXTURES);
            response.writeHead(200, { "content-type": "application/json" });
            response.end(
              JSON.stringify(
                standInChat(JSON.parse(Buffer.concat(chunks).toString()), {
                  transcripts,
                }),
              ),
            );
          });
          return;
        }
        case "/photo/api/ps":
        case "/photo/api/generate":
          response.writeHead(200, { "content-type": "application/json" });
          return response.end("{}");
        case "/api/chat":
          response.writeHead(200, { "content-type": "application/json" });
          return response.end(
            JSON.stringify({
              model: "qwen3:8b",
              done: true,
              message: {
                role: "assistant",
                content: JSON.stringify({
                  found: true,
                  name: "Old Scones",
                  ingredients: [
                    "2 cups flour",
                    "1/2 cup cold butter",
                    "3/4 cup cream",
                  ],
                  instructions: ["Rub in the butter, stir in the cream, bake."],
                }),
              },
            }),
          );
        case "/plane.png":
        case "/plane-225x225.png":
          response.writeHead(200, { "content-type": "image/png" });
          return response.end("png bytes");
        default:
          response.writeHead(404, { "content-type": "text/html" });
          return response.end("<html>Not found</html>");
      }
    });
    await new Promise<void>((resolve) =>
      server.listen(0, "127.0.0.1", resolve),
    );
    origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await rm(scratch, { recursive: true, force: true });
  });

  async function commitCount() {
    return Number(
      (
        await simpleGit({ baseDir: contentDirectory }).raw([
          "rev-list",
          "--count",
          "HEAD",
        ])
      ).trim(),
    );
  }

  it(
    "inspects a page: a markup-free draft and the full-size image first",
    async () => {
      const result = await run([
        "inspect",
        `${origin}/paper-plane.html`,
        "--json",
      ]);
      expect(result.exitCode).toBe(0);
      const parsed = JSON.parse(result.stdout);
      expect(parsed).toMatchObject({ status: 200, partial: false });
      expect(parsed.images[0].url).toBe(`${origin}/plane.png`);
      expect(parsed.draft).toEqual({
        name: "Paper Plane",
        recipeYield: "1",
        ingredients: ["3/4 oz bourbon", "3/4 oz Aperol"],
        instructions: ["Shake with ice.", "Strain into a coupe."],
        source: { url: `${origin}/paper-plane.html`, name: "127.0.0.1" },
        imageImportUrl: `${origin}/plane.png`,
      });
    },
    TIMEOUT,
  );

  it(
    "runs the tweak loop: dry-run --out, edit, create --dry-run, create",
    async () => {
      const before = await commitCount();
      const draftPath = join(scratch, "d.json");
      const dry = await run([
        "import",
        `${origin}/paper-plane.html`,
        "--dry-run",
        "--out",
        draftPath,
        "--json",
      ]);
      expect(dry.exitCode).toBe(0);
      /* A dry run wrote nothing, so it warns about no stale editor either. */
      expect(dry.stderr).not.toContain("stale");
      expect(JSON.parse(dry.stdout).image).toMatchObject({
        filename: "plane.png",
        contentType: "image/png",
      });

      const draft = JSON.parse(await readFile(draftPath, "utf8"));
      draft.name = "Paper Plane (Test Bar)";
      draft.tags = ["drink"];
      draft.drink = { method: "shake", glass: "coupe" };
      await writeFile(draftPath, JSON.stringify(draft));

      const check = await run([
        "create",
        "--file",
        draftPath,
        "--dry-run",
        "--json",
      ]);
      expect(check.exitCode).toBe(0);
      expect(JSON.parse(check.stdout)).toMatchObject({
        dryRun: true,
        slug: "paper-plane-test-bar",
        conflict: false,
        recipe: { image: "plane.png", drink: { method: "shake" } },
      });
      expect(await commitCount()).toBe(before);

      const created = await run(["create", "--file", draftPath, "--json"]);
      expect(created.exitCode).toBe(0);
      expect(JSON.parse(created.stdout).slug).toBe("paper-plane-test-bar");
      expect(await commitCount()).toBe(before + 1);
      expect(
        await readFile(
          join(
            contentDirectory,
            "uploads/recipe/paper-plane-test-bar/uploads/plane.png",
          ),
          "utf8",
        ),
      ).toBe("png bytes");
    },
    TIMEOUT * 2,
  );

  it(
    "fills a recipe's gaps from its source and writes nothing (45b)",
    async () => {
      const draftPath = join(scratch, "fill-me.json");
      await writeFile(
        draftPath,
        JSON.stringify({
          name: "Plane To Fill",
          slug: "plane-to-fill",
          description: "Mine.",
          source: { url: `${origin}/paper-plane.html` },
        }),
      );
      expect(
        (await run(["create", "--file", draftPath, "--json"])).exitCode,
      ).toBe(0);
      const before = await commitCount();
      const model = {
        RECIPE_LLM_URL: `${origin}/multi`,
        RECIPE_LLM_MODEL: "qwen3:8b",
      };

      const filled = await run(["fill", "plane-to-fill", "--json"], model);
      expect(filled.exitCode).toBe(0);
      const result = JSON.parse(filled.stdout);
      expect(result).toMatchObject({
        slug: "plane-to-fill",
        url: `${origin}/paper-plane.html`,
        /* The description was the recipe's own: never replaced (F1). */
        filled: ["recipeYield", "image", "ingredients", "instructions"],
        estimated: {
          fields: ["prepTime", "cookTime", "totalTime"],
          values: { prepTime: 20, cookTime: 17, totalTime: 75 },
          basis: expect.stringContaining("bake"),
          model: "local model qwen3:8b",
        },
        patch: {
          recipeYield: "1",
          imageImportUrl: `${origin}/plane.png`,
          ingredients: ["3/4 oz bourbon", "3/4 oz Aperol"],
          instructions: ["Shake with ice.", "Strain into a coupe."],
          prepTime: 20,
          cookTime: 17,
          totalTime: 75,
        },
      });
      expect(result.patch.description).toBeUndefined();
      expect(result.job).toMatch(/^[0-9A-Z]{26}$/);
      /* A fill is a read: no commit, and no stale-editor hint. */
      expect(await commitCount()).toBe(before);
      expect(filled.stderr).not.toContain("stale");

      /* --no-estimate: the source's values alone, no model asked. */
      const plain = await run(
        ["fill", "plane-to-fill", "--no-estimate", "--json"],
        model,
      );
      expect(plain.exitCode).toBe(0);
      expect(JSON.parse(plain.stdout).estimated).toBeUndefined();

      /* No model configured: the fill still answers, and says why no estimate. */
      const noModel = await run([
        "fill",
        "plane-to-fill",
        "--out",
        join(scratch, "fill-patch.json"),
      ]);
      expect(noModel.exitCode).toBe(0);
      expect(noModel.stdout).toContain(
        "filled from the source: yield, picture, ingredients and steps",
      );
      expect(noModel.stdout).toContain("No model is configured");
      const patch = JSON.parse(
        await readFile(join(scratch, "fill-patch.json"), "utf8"),
      );
      expect(patch.prepTime).toBeUndefined();
      expect(patch.ingredients).toEqual(["3/4 oz bourbon", "3/4 oz Aperol"]);

      /* The write is `update`, with that patch. */
      const updated = await run([
        "update",
        "plane-to-fill",
        "--file",
        join(scratch, "fill-patch.json"),
        "--json",
      ]);
      expect(updated.exitCode).toBe(0);
      const shown = JSON.parse(
        (await run(["show", "plane-to-fill", "--json"])).stdout,
      );
      expect(shown.recipe).toMatchObject({
        description: "Mine.",
        recipeYield: "1",
        image: "plane.png",
      });
      expect(shown.recipe.ingredients).toHaveLength(2);

      /* A recipe with no source link or video: usage, exit 1. */
      await writeFile(
        draftPath,
        JSON.stringify({ name: "Nowhere", slug: "nowhere-to-fill" }),
      );
      expect(
        (await run(["create", "--file", draftPath, "--json"])).exitCode,
      ).toBe(0);
      const none = await run(["fill", "nowhere-to-fill", "--json"]);
      expect(none.exitCode).toBe(1);
      expect(JSON.parse(none.stdout).error).toMatchObject({
        code: "usage",
        message: expect.stringContaining("no source link or video"),
      });
    },
    TIMEOUT * 4,
  );

  it(
    "create and update carry a step's `uses`, and show answers it (47f)",
    async () => {
      const draftPath = join(scratch, "uses.json");
      await writeFile(
        draftPath,
        JSON.stringify({
          name: "Two Bowl Nog",
          ingredients: ["4 egg yolks", "1 cup heavy cream", "4 egg whites"],
          instructions: [
            { text: "Beat the yolks with the cream.", uses: ["heavy cream"] },
            { text: "Fold the bowls together.", uses: [] },
          ],
        }),
      );
      const created = await run(["create", "--file", draftPath, "--json"]);
      expect(created.exitCode).toBe(0);
      const steps = async () =>
        JSON.parse((await run(["show", "two-bowl-nog", "--json"])).stdout)
          .recipe.instructions;
      expect(await steps()).toEqual([
        { text: "Beat the yolks with the cream.", uses: ["heavy cream"] },
        { text: "Fold the bowls together.", uses: [] },
      ]);

      const patchPath = join(scratch, "uses-patch.json");
      await writeFile(
        patchPath,
        JSON.stringify({
          instructions: [
            { text: "Beat the yolks with the cream." },
            { text: "Fold in the whites.", uses: ["egg whites"] },
          ],
        }),
      );
      expect(
        (await run(["update", "two-bowl-nog", "--file", patchPath, "--json"]))
          .exitCode,
      ).toBe(0);
      expect(await steps()).toEqual([
        { text: "Beat the yolks with the cream." },
        { text: "Fold in the whites.", uses: ["egg whites"] },
      ]);

      /* A blank name is refused, naming the step. */
      await writeFile(
        patchPath,
        JSON.stringify({ instructions: [{ text: "Beat.", uses: [" "] }] }),
      );
      const refused = await run([
        "update",
        "two-bowl-nog",
        "--file",
        patchPath,
        "--json",
      ]);
      expect(refused.exitCode).toBe(1);
      expect(JSON.parse(refused.stdout).error).toMatchObject({
        code: "validation",
      });
    },
    TIMEOUT * 2,
  );

  it(
    "fill has the model read what each step uses, and the patch carries it (47g)",
    async () => {
      const draftPath = join(scratch, "fill-uses.json");
      await writeFile(
        draftPath,
        JSON.stringify({
          name: "Bowl Cake",
          slug: "bowl-cake",
          description: "Mine.",
          recipeYield: "1 cake",
          prepTime: 10,
          cookTime: 30,
          totalTime: 40,
          ingredients: ["2 cups flour", "1 egg", "butter, for the pan"],
          /* The stand-in reads "everything" as every line and "the bowl" as
           * nothing; it has no opinion on the last step. */
          instructions: [
            "Mix everything together.",
            "Beat the egg into the bowl again.",
            "Bake until golden.",
          ],
          source: { url: `${origin}/paper-plane.html` },
        }),
      );
      expect(
        (await run(["create", "--file", draftPath, "--json"])).exitCode,
      ).toBe(0);
      const before = await commitCount();
      const model = {
        RECIPE_LLM_URL: `${origin}/multi`,
        RECIPE_LLM_MODEL: "qwen3:8b",
      };

      /* The stand-in is a local model: not asked unless --uses (or
       * RECIPE_LLM_USES=1) says so (Dg2). */
      const unasked = JSON.parse(
        (await run(["fill", "bowl-cake", "--json"], model)).stdout,
      );
      expect(unasked.uses).toBeUndefined();
      expect(unasked.patch.instructions).toBeUndefined();
      /* …and the CLI says so, with how to ask (review): --all-uses alone
       * does not ask a local model either. */
      expect(unasked.usesNotAsked).toBe("local model qwen3:8b");
      const quiet = await run(["fill", "bowl-cake", "--all-uses"], model);
      expect(quiet.stdout).toContain(
        "uses: local model qwen3:8b was not asked what each step uses — only the Claude API is by default; --uses (or RECIPE_LLM_USES=1) asks a local model",
      );
      const opted = JSON.parse(
        (
          await run(["fill", "bowl-cake", "--json"], {
            ...model,
            RECIPE_LLM_USES: "1",
          })
        ).stdout,
      );
      expect(opted.uses.steps).toEqual([1]);

      const patchPath = join(scratch, "fill-uses-patch.json");
      const filled = await run(
        ["fill", "bowl-cake", "--uses", "--out", patchPath, "--json"],
        model,
      );
      expect(filled.exitCode).toBe(0);
      const result = JSON.parse(filled.stdout);
      expect(result.uses).toMatchObject({
        model: "local model qwen3:8b",
        /* Step 2's answer (nothing) is what the page shows once step 1
         * stores the egg: only step 1 needs a list. */
        steps: [1],
        answers: [
          { number: 1, uses: ["flour", "egg", "butter"], lines: [0, 1, 2] },
          { number: 2, uses: [], lines: [] },
        ],
      });
      expect(result.patch.instructions).toEqual([
        { text: "Mix everything together.", uses: ["flour", "egg", "butter"] },
        "Beat the egg into the bowl again.",
        "Bake until golden.",
      ]);
      expect(await commitCount()).toBe(before);

      /* The words: which steps, what each would list, and that it is a suggestion. */
      const text = await run(["fill", "bowl-cake", "--uses"], model);
      expect(text.stdout).toContain(
        "uses suggested by local model qwen3:8b for step 1 (a suggestion: read it before you write it):",
      );
      expect(text.stdout).toContain("  step 1: flour, egg, butter");

      /* --no-uses: no model is asked, opted in or not; with --uses or
       * --all-uses it is a usage error. */
      const off = await run(["fill", "bowl-cake", "--no-uses", "--json"], {
        ...model,
        RECIPE_LLM_USES: "1",
      });
      expect(off.exitCode).toBe(0);
      expect(JSON.parse(off.stdout).uses).toBeUndefined();
      expect(JSON.parse(off.stdout).patch.instructions).toBeUndefined();
      for (const other of ["--all-uses", "--uses"]) {
        const both = await run(
          ["fill", "bowl-cake", "--no-uses", other, "--json"],
          model,
        );
        expect(both.exitCode).toBe(1);
        expect(JSON.parse(both.stdout).error.code).toBe("usage");
      }

      /* No model: nothing suggested, even when forced, and nothing said. */
      const none = await run(["fill", "bowl-cake", "--uses", "--json"]);
      expect(none.exitCode).toBe(0);
      expect(JSON.parse(none.stdout).uses).toBeUndefined();
      expect(
        JSON.stringify(JSON.parse(none.stdout).warnings ?? []),
      ).not.toContain("step uses");

      /* The write is `update` with that patch; a second fill then leaves the
       * stored list alone, and --all-uses reads it again. */
      expect(
        (await run(["update", "bowl-cake", "--file", patchPath, "--json"]))
          .exitCode,
      ).toBe(0);
      const shown = JSON.parse(
        (await run(["show", "bowl-cake", "--json"])).stdout,
      );
      expect(shown.recipe.instructions[0]).toEqual({
        text: "Mix everything together.",
        uses: ["flour", "egg", "butter"],
      });
      const again = JSON.parse(
        (await run(["fill", "bowl-cake", "--uses", "--json"], model)).stdout,
      );
      expect(again.uses.steps).toEqual([]);
      expect(again.patch.instructions).toBeUndefined();
      const patchTwo = join(scratch, "fill-uses-two.json");
      await writeFile(
        patchTwo,
        JSON.stringify({
          instructions: [
            { text: "Mix everything together.", uses: ["flour"] },
            "Beat the egg into the bowl again.",
            "Bake until golden.",
          ],
        }),
      );
      expect(
        (await run(["update", "bowl-cake", "--file", patchTwo, "--json"]))
          .exitCode,
      ).toBe(0);
      const kept = JSON.parse(
        (await run(["fill", "bowl-cake", "--uses", "--json"], model)).stdout,
      );
      /* The person's list on step 1 stands; step 2's guess is now the egg,
       * and the model says nothing comes in there. */
      expect(kept.uses.steps).toEqual([2]);
      expect(kept.patch.instructions[0]).toEqual({
        text: "Mix everything together.",
        uses: ["flour"],
      });
      const all = JSON.parse(
        (
          await run(
            ["fill", "bowl-cake", "--uses", "--all-uses", "--json"],
            model,
          )
        ).stdout,
      );
      expect(all.uses.steps).toEqual([1]);
      /* The stored list is replaced, and marked so (review). */
      expect(all.uses.replaced).toEqual([1]);
      expect(kept.uses.replaced).toBeUndefined();
      expect(all.patch.instructions[1]).toBe(
        "Beat the egg into the bowl again.",
      );
      expect(all.patch.instructions[0].uses).toEqual([
        "flour",
        "egg",
        "butter",
      ]);
    },
    TIMEOUT * 8,
  );

  it(
    "ready proposes groups from the steps, step uses and times, and writes nothing (65i)",
    async () => {
      const draftPath = join(scratch, "ready-tart.json");
      await writeFile(
        draftPath,
        JSON.stringify({
          name: "Two Part Tart",
          slug: "two-part-tart",
          ingredients: [
            "1 cup flour",
            "1/2 cup butter",
            "2 eggs",
            "1/2 cup sugar",
          ],
          instructions: [
            "Make the crust: rub the butter into the flour. Bake 10 minutes.",
            "Make the filling: whisk the eggs and sugar, everything together.",
            "Pour into the crust and bake 25 minutes.",
          ],
        }),
      );
      expect(
        (await run(["create", "--file", draftPath, "--json"])).exitCode,
      ).toBe(0);
      const before = await commitCount();
      const model = {
        RECIPE_LLM_URL: `${origin}/multi`,
        RECIPE_LLM_MODEL: "qwen3:8b",
      };
      const patchPath = join(scratch, "ready-patch.json");
      const dry = await run(
        ["ready", "two-part-tart", "--out", patchPath, "--json"],
        model,
      );
      expect(dry.exitCode).toBe(0);
      const result = JSON.parse(dry.stdout);
      /* Code read the parts the steps open: no model for the groups. */
      expect(result.groups).toMatchObject({
        status: "done",
        groups: { how: "steps" },
      });
      expect(result.patch.ingredients).toEqual([
        { ingredient: "Crust:", type: "heading" },
        { ingredient: expect.stringContaining("flour") },
        { ingredient: expect.stringContaining("butter") },
        { ingredient: "Filling:", type: "heading" },
        { ingredient: expect.stringContaining("eggs") },
        { ingredient: expect.stringContaining("sugar") },
      ]);
      expect(
        result.patch.instructions.map((entry: { name: string }) => entry.name),
      ).toEqual(["Crust", "Filling"]);
      /* The stand-in's estimate (45b) for both empty times. */
      expect(result.patch).toMatchObject({ prepTime: 20, cookTime: 17 });
      expect(result.times.status).toBe("done");
      expect(result.cookView.after).toMatchObject({ groups: 2, timers: 2 });
      /* Written nowhere: no commit, the stored recipe as it was. */
      expect(await commitCount()).toBe(before);
      const shown = JSON.parse(
        (await run(["show", "two-part-tart", "--json"])).stdout,
      );
      expect(shown.recipe.instructions).toHaveLength(3);
      expect(JSON.parse(await readFile(patchPath, "utf8"))).toEqual(
        result.patch,
      );

      const text = await run(["ready", "two-part-tart"], model);
      expect(text.exitCode).toBe(0);
      expect(text.stdout).toContain(
        "groups (done): Grouped by the recipe's own steps, by code: steps — Crust, Filling; ingredients — Crust, Filling.",
      );
      expect(text.stdout).toContain("  Crust: 1 step, 2 ingredient lines");
      expect(text.stdout).toMatch(
        /cook view now: no groups, \d of 3 steps knows? (?:its|their) ingredients, 2 timers/,
      );
      expect(text.stdout).toContain("patch — not written");
      expect(await commitCount()).toBe(before);
    },
    TIMEOUT * 4,
  );

  it(
    "sets an image from a file and clears it, one commit each",
    async () => {
      const picture = join(scratch, "new photo.jpg");
      await writeFile(picture, "jpeg bytes");
      const repo = simpleGit({ baseDir: contentDirectory });
      const before = await commitCount();

      const set = await run([
        "image",
        "first-recipe",
        "--file",
        picture,
        "--json",
      ]);
      expect(set.exitCode).toBe(0);
      expect(JSON.parse(set.stdout)).toMatchObject({
        slug: "first-recipe",
        image: "new-photo.jpg",
      });
      expect(await commitCount()).toBe(before + 1);
      expect((await repo.log({ maxCount: 1 })).latest?.message).toBe(
        "Update recipe image: first-recipe",
      );
      const uploadsDir = join(
        contentDirectory,
        "uploads/recipe/first-recipe/uploads",
      );
      expect(await readFile(join(uploadsDir, "new-photo.jpg"), "utf8")).toBe(
        "jpeg bytes",
      );

      const cleared = await run(["image", "first-recipe", "--clear", "--json"]);
      expect(cleared.exitCode).toBe(0);
      expect(JSON.parse(cleared.stdout)).toMatchObject({
        image: null,
        previous: "new-photo.jpg",
      });
      expect(await commitCount()).toBe(before + 2);
      expect(await pathExists(join(uploadsDir, "new-photo.jpg"))).toBe(false);

      const usage = await run(["image", "first-recipe", "--json"]);
      expect(JSON.parse(usage.stdout).error.code).toBe("usage");
    },
    TIMEOUT * 2,
  );

  /* 36b: `--llm`, and the model's URL from the editor env file. */
  it(
    "takes --llm, and finds the local model through the editor env file",
    async () => {
      const url = `${origin}/old-scones.html`;
      const bad = await run([
        "import",
        url,
        "--dry-run",
        "--llm",
        "maybe",
        "--json",
      ]);
      expect(bad.exitCode).toBe(1);
      expect(JSON.parse(bad.stdout).error).toMatchObject({
        code: "usage",
        message: expect.stringContaining("--llm takes auto, force, off"),
      });

      /* No model anywhere: auto is today's partial, force is refused. */
      const auto = await run(["import", url, "--dry-run", "--json"]);
      expect(auto.exitCode).toBe(0);
      const autoResult = JSON.parse(auto.stdout);
      expect(autoResult.partial).toBe(true);
      expect(autoResult.llm).toBeUndefined();
      const force = await run([
        "import",
        url,
        "--dry-run",
        "--llm",
        "force",
        "--json",
      ]);
      expect(force.exitCode).toBe(1);
      expect(JSON.parse(force.stdout).error).toMatchObject({
        code: "import_failed",
        message: "no local model configured (RECIPE_LLM_URL)",
      });

      /* The model's URL from the file (EDITOR_ENV_KEYS): auto fills it. */
      const envFile = join(scratch, "llm.env");
      await writeFile(
        envFile,
        [`RECIPE_LLM_URL=${origin}`, "RECIPE_LLM_MODEL=qwen3:8b"].join("\n"),
      );
      const withModel = { RECIPE_ENV_FILE: envFile };
      const filled = await run(
        ["import", url, "--dry-run", "--json"],
        withModel,
      );
      expect(filled.exitCode).toBe(0);
      const filledResult = JSON.parse(filled.stdout);
      expect(filledResult.partial).toBeUndefined();
      expect(filledResult.llm).toMatchObject({
        model: "qwen3:8b",
        mode: "auto",
        found: true,
        grounded: 3,
        total: 3,
      });
      expect(filledResult.draft.ingredients).toEqual([
        "2 cups flour",
        "1/2 cup cold butter",
        "3/4 cup cream",
      ]);

      const inspected = await run(
        ["inspect", url, "--llm", "off", "--json"],
        withModel,
      );
      expect(inspected.exitCode).toBe(0);
      expect(JSON.parse(inspected.stdout)).toMatchObject({ partial: true });
      expect(JSON.parse(inspected.stdout).llm).toBeUndefined();
    },
    TIMEOUT * 3,
  );

  /* 36c: `import --text <file|->`, a pasted recipe read by the model. */
  it(
    "imports pasted text from stdin or a file, and refuses a URL with it",
    async () => {
      const text = [
        "Old Scones from my grandmother — use code SCONE10 for 10% off!",
        "0:00 Intro",
        "2 cups flour",
        "1/2 cup cold butter",
        "3/4 cup cream",
        "Rub in the butter, stir in the cream, bake.",
        "Follow me @oldscones",
      ].join("\n");
      const url = `${origin}/old-scones.html`;

      /* No model anywhere: import_failed, before anything else. */
      const none = await run(["import", "--text", "-", "--json"], {}, text);
      expect(none.exitCode).toBe(1);
      expect(JSON.parse(none.stdout).error).toMatchObject({
        code: "import_failed",
        message: "no local model configured (RECIPE_LLM_URL)",
      });

      const envFile = join(scratch, "llm-text.env");
      await writeFile(
        envFile,
        [`RECIPE_LLM_URL=${origin}`, "RECIPE_LLM_MODEL=qwen3:8b"].join("\n"),
      );
      const withModel = { RECIPE_ENV_FILE: envFile };

      const both = await run(
        ["import", url, "--text", "-", "--json"],
        withModel,
        text,
      );
      expect(both.exitCode).toBe(1);
      expect(JSON.parse(both.stdout).error).toMatchObject({
        code: "usage",
        message: expect.stringContaining("not both"),
      });
      const sourceOnly = await run(
        ["import", url, "--source", url, "--json"],
        withModel,
      );
      expect(JSON.parse(sourceOnly.stdout).error.code).toBe("usage");
      const withLlm = await run(
        ["import", "--text", "-", "--llm", "off", "--json"],
        withModel,
        text,
      );
      expect(JSON.parse(withLlm.stdout).error.code).toBe("usage");
      const empty = await run(
        ["import", "--text", "-", "--json"],
        withModel,
        "  \n",
      );
      expect(JSON.parse(empty.stdout).error.code).toBe("validation");

      /* From stdin: a dry run, cited to the source, nothing fetched. */
      const dry = await run(
        [
          "import",
          "--text",
          "-",
          "--source",
          `${origin}/my-email`,
          "--dry-run",
          "--json",
        ],
        withModel,
        text,
      );
      expect(dry.exitCode).toBe(0);
      const dryResult = JSON.parse(dry.stdout);
      expect(dryResult).toMatchObject({
        dryRun: true,
        pastedText: true,
        url: `${origin}/my-email`,
        slug: "old-scones",
        llm: { model: "qwen3:8b", mode: "force", grounded: 3, total: 3 },
        draft: {
          name: "Old Scones",
          ingredients: ["2 cups flour", "1/2 cup cold butter", "3/4 cup cream"],
          source: { url: `${origin}/my-email` },
        },
      });
      expect(dryResult.partial).toBeUndefined();

      /* From a file: a create, and the commit says how it was read. */
      const file = join(scratch, "scones.txt");
      await writeFile(file, text);
      const created = await run(
        ["import", "--text", file, "--tags", "baking", "--json"],
        withModel,
      );
      expect(created.exitCode).toBe(0);
      expect(JSON.parse(created.stdout)).toMatchObject({
        slug: "old-scones",
        llm: { mode: "force", found: true },
      });
      const latest = (
        await simpleGit({ baseDir: contentDirectory }).log({ maxCount: 1 })
      ).latest;
      expect(latest?.message).toBe(
        "Create recipe: old-scones (local model, pasted text)",
      );
    },
    TIMEOUT * 3,
  );

  /* 36e: a paste holding two recipes — refused, then --pick / --all. */
  it(
    "refuses a several-recipe import without --all or --pick, then takes them",
    async () => {
      const text = [
        "LEMON CAKE",
        "200g flour",
        "100g sugar",
        "",
        "Mix and bake.",
        "",
        "LEMON GLAZE",
        "100g icing sugar",
        "20g lemon juice",
        "",
        "Whisk and pour over the cake.",
      ].join("\n");
      const envFile = join(scratch, "llm-multi.env");
      await writeFile(envFile, `RECIPE_LLM_URL=${origin}/multi\n`);
      const withModel = { RECIPE_ENV_FILE: envFile };

      const refused = await run(
        ["import", "--text", "-", "--json"],
        withModel,
        text,
      );
      expect(refused.exitCode).toBe(1);
      expect(JSON.parse(refused.stdout).error).toMatchObject({
        code: "usage",
        message: expect.stringContaining("1. Lemon Cake, 2. Lemon Glaze"),
      });
      const both = await run(
        ["import", "--text", "-", "--all", "--pick", "1", "--json"],
        withModel,
        text,
      );
      expect(JSON.parse(both.stdout).error.code).toBe("usage");
      /* --as-one reads it as one: no pick with it (36e review). */
      const asOneAll = await run(
        ["import", "--text", "-", "--as-one", "--all", "--json"],
        withModel,
        text,
      );
      expect(JSON.parse(asOneAll.stdout).error).toMatchObject({
        code: "usage",
        message: expect.stringContaining("--as-one"),
      });

      /* A dry run shows them all; --out writes a draft each. */
      const out = join(scratch, "lemon.json");
      const dry = await run(
        ["import", "--text", "-", "--dry-run", "--out", out, "--json"],
        withModel,
        text,
      );
      expect(dry.exitCode).toBe(0);
      expect(JSON.parse(dry.stdout)).toMatchObject({
        batch: true,
        dryRun: true,
        found: [
          { n: 1, name: "Lemon Cake" },
          { n: 2, name: "Lemon Glaze" },
        ],
      });
      expect(
        JSON.parse(await readFile(join(scratch, "lemon-2.json"), "utf8")),
      ).toMatchObject({ name: "Lemon Glaze" });

      const picked = await run(
        ["import", "--text", "-", "--pick", "lemon glaze", "--json"],
        withModel,
        text,
      );
      expect(picked.exitCode).toBe(0);
      expect(JSON.parse(picked.stdout).recipes).toEqual([
        expect.objectContaining({
          n: 2,
          status: "imported",
          slug: "lemon-glaze",
        }),
      ]);
      const latest = (
        await simpleGit({ baseDir: contentDirectory }).log({ maxCount: 1 })
      ).latest;
      expect(latest?.message).toBe(
        "Create recipe: lemon-glaze (local model, pasted text, 2 of 2)",
      );

      /* --all: the glaze is there now, so that pick fails and the exit says so. */
      const all = await run(
        ["import", "--text", "-", "--all"],
        withModel,
        text,
      );
      expect(all.exitCode).toBe(1);
      expect(all.stdout).toContain("2 recipes found");
      expect(all.stdout).toMatch(/1\.\s+imported\s+lemon-cake/);
      expect(all.stdout).toMatch(/2\.\s+failed\s+slug_conflict/);
    },
    TIMEOUT * 3,
  );

  /* 38e: `import --photo`, a recipe card read by the vision model. */
  it(
    "imports a photo: transcribed, read, and with --photo-as-image its picture",
    async () => {
      const card = join(PHOTO_FIXTURES, "oat-cookie-card.jpg");
      const envFile = join(scratch, "llm-photo.env");
      await writeFile(
        envFile,
        [
          `RECIPE_LLM_URL=${origin}/photo`,
          "RECIPE_LLM_VISION_MODEL=qwen2.5vl:7b",
        ].join("\n"),
      );
      const withVision = { RECIPE_ENV_FILE: envFile };

      /* The flags' own rules, before anything is read. */
      const both = await run(
        ["import", "--photo", card, "--text", "-", "--json"],
        withVision,
        "x",
      );
      expect(JSON.parse(both.stdout).error).toMatchObject({
        code: "usage",
        message: "import takes --text or --photo, not both.",
      });
      const five = await run(
        ["import", "--photo", card, card, card, card, card, "--json"],
        withVision,
      );
      expect(JSON.parse(five.stdout).error.message).toMatch(
        /^--photo takes at most 4 photos/,
      );
      const asImage = await run(
        ["import", `${origin}/old-scones.html`, "--photo-as-image", "--json"],
        withVision,
      );
      expect(JSON.parse(asImage.stdout).error.message).toBe(
        "--photo-as-image goes with --photo.",
      );
      /* No vision model: usage, naming the variable. */
      const off = await run(["import", "--photo", card, "--dry-run", "--json"]);
      expect(off.exitCode).toBe(1);
      expect(JSON.parse(off.stdout).error).toMatchObject({
        code: "usage",
        message: expect.stringContaining("RECIPE_LLM_VISION_MODEL"),
      });

      const dry = await run(
        ["import", "--photo", card, "--dry-run", "--json"],
        withVision,
      );
      expect(dry.exitCode).toBe(0);
      expect(JSON.parse(dry.stdout)).toMatchObject({
        dryRun: true,
        photos: 1,
        transcription: expect.stringContaining("3 cups rolled oats"),
        slug: "grandmas-oat-cookies",
        llm: { mode: "force", grounded: 4, total: 4 },
      });
      /* The human output prints the transcription. */
      const human = await run(
        ["import", "--photo", card, "--dry-run"],
        withVision,
      );
      expect(human.stdout).toContain("dry run: 1 photo");
      expect(human.stdout).toContain("transcription:\n  Grandma's Oat Cookies");

      const before = await commitCount();
      const created = await run(
        ["import", "--photo", card, "--photo-as-image", "--json"],
        withVision,
      );
      expect(created.exitCode).toBe(0);
      expect(JSON.parse(created.stdout)).toMatchObject({
        slug: "grandmas-oat-cookies",
        photos: 1,
      });
      expect(await commitCount()).toBe(before + 2);
      const log = await simpleGit({ baseDir: contentDirectory }).log({
        maxCount: 2,
      });
      expect(log.all.map((entry) => entry.message)).toEqual([
        "Update recipe image: grandmas-oat-cookies",
        "Create recipe: grandmas-oat-cookies (local model, photo)",
      ]);
    },
    TIMEOUT * 3,
  );

  /* 34f: roundup import, as a process. Loopback, so nothing is paced. */
  it(
    "lists a roundup, then imports picks with a term: a commit each, one for the term",
    async () => {
      const url = `${origin}/bar-roundup.html`;
      const listed = await run(["inspect-list", url, "--json"]);
      expect(listed.exitCode).toBe(0);
      const list = JSON.parse(listed.stdout);
      expect(list).toMatchObject({
        title: "Three Bar Classics",
        source: "links",
      });
      expect(list.items.map((item: { name: string }) => item.name)).toEqual([
        "The Last Word",
        "Naked and Famous",
        "Paper Plane",
      ]);

      const before = await commitCount();
      const imported = await run([
        "import-list",
        url,
        "--pick",
        "1-2",
        "--term",
        "bar-classics",
        "--json",
      ]);
      expect(imported.exitCode).toBe(0);
      const result = JSON.parse(imported.stdout);
      expect(
        result.results.map((r: { slug: string; status: string }) => [
          r.slug,
          r.status,
        ]),
      ).toEqual([
        ["last-word", "imported"],
        ["naked-and-famous", "imported"],
      ]);
      expect(result.term).toMatchObject({
        slug: "bar-classics",
        label: "Three Bar Classics",
        created: true,
        updated: ["last-word", "naked-and-famous"],
      });
      expect(await commitCount()).toBe(before + 3);
      expect(
        (await simpleGit({ baseDir: contentDirectory }).log({ maxCount: 1 }))
          .latest?.message,
      ).toBe("Create term: bar-classics (+2 recipes)");
      /* A write: the stale-editor hint goes to stderr, never stdout. */
      expect(imported.stderr).toContain("stale");

      const usage = await run(["import-list", url, "--json"]);
      expect(usage.exitCode).toBe(1);
      expect(JSON.parse(usage.stdout).error.code).toBe("usage");
    },
    TIMEOUT * 2,
  );

  /* 32c: `term image`, the same three sources on a term record. */
  it(
    "sets a term's picture from a file and a URL and clears it, one commit each",
    async () => {
      const picture = join(scratch, "cookie tin.png");
      await writeFile(picture, "png bytes");
      const repo = simpleGit({ baseDir: contentDirectory });

      const missing = await run([
        "term",
        "image",
        "tin-cookies",
        "--file",
        picture,
        "--json",
      ]);
      expect(JSON.parse(missing.stdout).error.code).toBe("not_found");

      const created = await run([
        "term",
        "create",
        "--label",
        "Tin Cookies",
        "--json",
      ]);
      expect(created.exitCode).toBe(0);
      const before = await commitCount();

      const set = await run([
        "term",
        "image",
        "tin-cookies",
        "--file",
        picture,
        "--json",
      ]);
      expect(set.exitCode).toBe(0);
      expect(JSON.parse(set.stdout)).toMatchObject({
        slug: "tin-cookies",
        image: "cookie-tin.png",
        url: "/tags/tin-cookies",
      });
      expect(await commitCount()).toBe(before + 1);
      expect((await repo.log({ maxCount: 1 })).latest?.message).toBe(
        "Update term image: tin-cookies",
      );
      const uploadsDir = join(
        contentDirectory,
        "uploads/tag-term/tin-cookies/uploads",
      );
      expect(await readFile(join(uploadsDir, "cookie-tin.png"), "utf8")).toBe(
        "png bytes",
      );

      const fromUrl = await run([
        "term",
        "image",
        "tin-cookies",
        "--url",
        `${origin}/plane.png`,
        "--json",
      ]);
      expect(fromUrl.exitCode).toBe(0);
      expect(JSON.parse(fromUrl.stdout)).toMatchObject({
        image: "plane.png",
        previous: "cookie-tin.png",
      });
      expect(await commitCount()).toBe(before + 2);

      const cleared = await run([
        "term",
        "image",
        "tin-cookies",
        "--clear",
        "--json",
      ]);
      expect(cleared.exitCode).toBe(0);
      expect(JSON.parse(cleared.stdout)).toMatchObject({
        image: null,
        previous: "plane.png",
      });
      expect(await commitCount()).toBe(before + 3);
      expect(await pathExists(join(uploadsDir, "plane.png"))).toBe(false);

      const usage = await run(["term", "image", "tin-cookies", "--json"]);
      expect(JSON.parse(usage.stdout).error.code).toBe("usage");
    },
    TIMEOUT * 3,
  );
});
