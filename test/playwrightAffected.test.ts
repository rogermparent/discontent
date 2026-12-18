// @vitest-environment node
//
// 66t2: the Recipe Playwright specs a pull request's changes reach
// (`editor/scripts/playwright-affected.mjs`).
import { describe, expect, it } from "vitest";

import {
  MAX_SHARDS,
  MS_PER_SHARD,
  affectedSpecs,
  shardCount,
} from "../websites/recipe-website/editor/scripts/playwright-affected.mjs";
import { listSpecFiles } from "../websites/recipe-website/editor/scripts/playwright-shards.mjs";

const EDITOR = "websites/recipe-website/editor";

/** A small suite, so each case names exactly what it expects. */
const SPECS: Record<string, string> = {
  "tests/curator.spec.ts": 'await page.goto("/curator");',
  "tests/curator-reach.spec.ts": "the Curator link in the header",
  "tests/mcp-http.spec.ts": 'await request.post("/api/mcp")',
  "tests/api-write.spec.ts": '["exec", "tsx", "cli/index.ts"]',
  "tests/shopping.spec.ts": 'await resetData("shopping");',
  "tests/shopping-lists.spec.ts": 'await resetData("shopping");',
  "tests/recipe.spec.ts": 'await resetData("three-recipes");',
  "tests/settings-tools.spec.ts": 'await page.goto("/settings/tools");',
};
const io = {
  specFiles: Object.keys(SPECS).sort(),
  readSpec: (file: string) => SPECS[file] ?? "",
};
const affected = (...paths: string[]) => affectedSpecs(paths, io);

describe("affectedSpecs", () => {
  it("runs the whole suite for anything shared", () => {
    for (const path of [
      "packages/cms/content/write.ts",
      "pnpm-lock.yaml",
      `${EDITOR}/package.json`,
      ".github/workflows/playwright.yml",
      "websites/recipe-website/common/components/ShoppingPage/Layers.tsx",
      `${EDITOR}/playwright/support/test.ts`,
      `${EDITOR}/playwright.config.ts`,
      `${EDITOR}/playwright/fixtures/users/admin@nextmail.com`,
      `${EDITOR}/scripts/playwright-shards.mjs`,
      `${EDITOR}/next.config.mjs`,
      `${EDITOR}/src/app/layout.tsx`,
      `${EDITOR}/src/instrumentation.ts`,
      `${EDITOR}/public/sw.js`,
    ]) {
      expect(affected(path), path).toMatchObject({ full: true });
    }
  });

  it("runs the whole suite for recipe-site code no rule narrows", () => {
    const result = affected(
      `${EDITOR}/controller/agent/held.ts`,
      `${EDITOR}/src/app/(recipes)/shopping/page.tsx`,
    );
    expect(result).toEqual({
      full: true,
      reason: expect.stringContaining("shopping/page.tsx: no rule narrows it"),
    });
  });

  it("runs the specs that say curator, MCP or the CLI for the curator's code", () => {
    const expected = {
      full: false,
      specs: [
        "tests/api-write.spec.ts",
        "tests/curator-reach.spec.ts",
        "tests/curator.spec.ts",
        "tests/mcp-http.spec.ts",
      ],
    };
    for (const path of [
      `${EDITOR}/controller/agent/intents/online.ts`,
      `${EDITOR}/src/curator/ResultCards.tsx`,
      `${EDITOR}/src/app/(editor)/curator/page.tsx`,
      `${EDITOR}/src/app/api/agent/waiting/route.ts`,
      `${EDITOR}/mcp/registry.ts`,
      `${EDITOR}/cli/backend/local.ts`,
    ]) {
      expect(affected(path), path).toMatchObject(expected);
    }
  });

  it("adds Settings › Tools' specs for the curator's settings", () => {
    expect(
      affected(
        `${EDITOR}/src/app/(editor)/(settings)/settings/tools/CuratorAdvanced.tsx`,
      ),
    ).toMatchObject({
      full: false,
      specs: expect.arrayContaining([
        "tests/curator.spec.ts",
        "tests/settings-tools.spec.ts",
      ]),
    });
    // Another file on that page is not the curator's.
    expect(
      affected(`${EDITOR}/src/app/(editor)/(settings)/settings/tools/page.tsx`),
    ).toMatchObject({ full: true });
  });

  it("runs a changed spec, or the spec whose baselines moved", () => {
    expect(
      affected(
        `${EDITOR}/playwright/tests/recipe.spec.ts`,
        `${EDITOR}/playwright/tests/__screenshots__/shopping.spec.ts/list-e2e.png`,
      ),
    ).toMatchObject({
      full: false,
      specs: ["tests/recipe.spec.ts", "tests/shopping.spec.ts"],
    });
  });

  it("runs nothing for a deleted spec", () => {
    expect(affected(`${EDITOR}/playwright/tests/gone.spec.ts`)).toMatchObject({
      full: false,
      specs: [],
    });
  });

  it("runs the specs that load a changed content fixture", () => {
    expect(
      affected(
        `${EDITOR}/playwright/fixtures/test-content/shopping/recipes/data/a/recipe.json`,
      ),
    ).toMatchObject({
      full: false,
      specs: ["tests/shopping-lists.spec.ts", "tests/shopping.spec.ts"],
    });
  });

  it("runs no recipe spec for prose, the export, scripts, unit tests or another site", () => {
    expect(
      affected(
        "packages/cms/docs/incremental-regeneration.md",
        "websites/recipe-website/docs/agent-epic-66.md",
        "websites/recipe-website/README.md",
        "CLAUDE.md",
        "websites/recipe-website/export/src/app/page.tsx",
        `${EDITOR}/playwright/export/offline.spec.ts`,
        `${EDITOR}/playwright.export.config.ts`,
        `${EDITOR}/playwright/fixture-generators/many-recipes.ts`,
        `${EDITOR}/scripts/curator-cases.json`,
        `${EDITOR}/scripts/agent-measure.ts`,
        `${EDITOR}/.env.example`,
        "test/playwrightAffected.test.ts",
        ".claude/skills/recipe-curator/SKILL.md",
        "websites/portfolio/editor/src/app/page.tsx",
      ),
    ).toEqual({
      full: false,
      specs: [],
      reasons: expect.any(Object),
    });
  });

  it("leaves the script the server imports to the whole suite", () => {
    expect(affected(`${EDITOR}/scripts/nutritionFromSources.ts`)).toMatchObject(
      { full: true },
    );
  });

  it("unions the specs of several narrowed paths", () => {
    expect(
      affected(
        `${EDITOR}/mcp/http.ts`,
        `${EDITOR}/playwright/tests/recipe.spec.ts`,
      ),
    ).toMatchObject({
      full: false,
      specs: [
        "tests/api-write.spec.ts",
        "tests/curator-reach.spec.ts",
        "tests/curator.spec.ts",
        "tests/mcp-http.spec.ts",
        "tests/recipe.spec.ts",
      ],
    });
  });

  it("narrows a curator change in the real suite to a fraction of it", () => {
    const real = listSpecFiles();
    const result = affectedSpecs([`${EDITOR}/controller/agent/held.ts`]);
    expect(result.full).toBe(false);
    if (result.full) return;
    expect(result.specs).toContain("tests/curator.spec.ts");
    expect(result.specs).toContain("tests/mcp-http.spec.ts");
    expect(result.specs.every((spec) => real.includes(spec))).toBe(true);
    expect(result.specs.length).toBeLessThan(real.length / 4);
  });
});

describe("shardCount", () => {
  const weights = {
    "tests/a.spec.ts": MS_PER_SHARD,
    "tests/b.spec.ts": MS_PER_SHARD,
    "tests/c.spec.ts": 60_000,
  };

  it("runs one shard per MS_PER_SHARD of recorded time, at least one", () => {
    expect(shardCount(["tests/c.spec.ts"], weights)).toBe(1);
    expect(shardCount(["tests/a.spec.ts", "tests/b.spec.ts"], weights)).toBe(2);
  });

  it("never runs more than the whole suite's shards", () => {
    const many = Object.fromEntries(
      Array.from({ length: 20 }, (_, i) => [
        `tests/${i}.spec.ts`,
        MS_PER_SHARD,
      ]),
    );
    expect(shardCount(Object.keys(many), many)).toBe(MAX_SHARDS);
  });

  it("weighs a spec with no recorded time at the median", () => {
    expect(shardCount(["tests/new.spec.ts"], weights)).toBe(1);
  });
});
