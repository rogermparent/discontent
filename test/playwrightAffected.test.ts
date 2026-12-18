// @vitest-environment node
//
// 66t2: the Recipe Playwright specs a pull request's changes reach
// (`editor/scripts/playwright-affected.mjs`).
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

import {
  MAX_SHARDS,
  MS_PER_SHARD,
  RULES,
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
  "tests/make.spec.ts": 'await page.goto("/make");',
  "tests/drinks.spec.ts": 'await page.goto("/drinks");',
  "tests/holidays.spec.ts": 'await page.goto("/holidays/christmas");',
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
      "websites/recipe-website/common/components/Homepage/Feasts.tsx",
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
      `${EDITOR}/src/app/(recipes)/search/page.tsx`,
    );
    expect(result).toEqual({
      full: true,
      reason: expect.stringContaining("search/page.tsx: no rule narrows it"),
    });
  });

  it("runs the shopping specs for /shopping's own files (67t)", () => {
    const expected = {
      full: false,
      specs: ["tests/shopping-lists.spec.ts", "tests/shopping.spec.ts"],
    };
    for (const path of [
      "websites/recipe-website/common/components/ShoppingPage/Layers.tsx",
      "websites/recipe-website/common/components/ShoppingPage/shopState.ts",
      `${EDITOR}/src/app/(recipes)/shopping/page.tsx`,
      `${EDITOR}/src/app/(recipes)/shopping/ShoppingWithModel.tsx`,
      `${EDITOR}/controller/actions/shoppingTidy.ts`,
      `${EDITOR}/src/app/api/shopping/tidy/runs/route.ts`,
    ]) {
      expect(affected(path), path).toMatchObject(expected);
    }
  });

  it("runs the whole suite for the shopping code other pages render", () => {
    for (const path of [
      "websites/recipe-website/common/components/ShoppingPage/AddToShopping.tsx",
      "websites/recipe-website/common/components/ShoppingPage/useShoppingList.ts",
      `${EDITOR}/controller/actions/shopping.ts`,
    ]) {
      expect(affected(path), path).toMatchObject({ full: true });
    }
  });

  it("runs the Make specs for /make's own files, and Drinks' and Holidays' for the parts they share (67t)", () => {
    for (const path of [
      "websites/recipe-website/common/components/MakePage/index.tsx",
      "websites/recipe-website/common/components/MakePage/tagTree.ts",
      `${EDITOR}/src/app/(recipes)/make/page.tsx`,
    ]) {
      expect(affected(path), path).toMatchObject({
        full: false,
        specs: ["tests/make.spec.ts"],
      });
    }
    expect(
      affected(
        "websites/recipe-website/common/components/MakePage/KindMenu.tsx",
      ),
    ).toMatchObject({
      full: false,
      specs: [
        "tests/drinks.spec.ts",
        "tests/holidays.spec.ts",
        "tests/make.spec.ts",
      ],
    });
  });

  it("runs the whole suite for the Make code other pages and the server reach", () => {
    for (const path of [
      "websites/recipe-website/common/components/MakePage/makeMath.ts",
      "websites/recipe-website/common/components/MakePage/kinds.ts",
      "websites/recipe-website/common/components/MakePage/Tape.tsx",
      // In both apps' `globals.css`.
      "websites/recipe-website/common/components/MakePage/make.css",
    ]) {
      expect(affected(path), path).toMatchObject({ full: true });
    }
  });

  it("runs no spec for the shard timings", () => {
    expect(affected(`${EDITOR}/playwright/timings.json`)).toMatchObject({
      full: false,
      specs: [],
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

// 67t: a seam in shared code says who may reach its files, and this holds it
// to that against the source. The graph is the recipe site's own modules,
// by their static and dynamic imports (`recipe-website-common/…`,
// `recipe-editor/…`, `@/…` and relative), types included.
describe("the seams' reach", () => {
  const REPO = join(dirname(fileURLToPath(import.meta.url)), "..");
  const SITE = "websites/recipe-website";
  /** Where the site's code lives: not `content`, `.next`, the suites. */
  const ROOTS = [
    "common/components",
    "common/config",
    "common/context",
    "common/controller",
    "common/util",
    "editor/src",
    "editor/controller",
    "editor/cli",
    "editor/mcp",
    "editor/migrations",
    "editor/scripts",
    "export/src",
  ].map((dir) => `${SITE}/${dir}`);
  const CODE = /\.(tsx?|mjs|js)$/;

  function walk(dir: string, out: string[]) {
    for (const entry of readdirSync(join(REPO, dir), { withFileTypes: true })) {
      const path = `${dir}/${entry.name}`;
      if (entry.isDirectory()) walk(path, out);
      else if (entry.isFile() && CODE.test(entry.name)) out.push(path);
    }
    return out;
  }
  const files = ROOTS.flatMap((root) => walk(root, []));

  const EXTENSIONS = [
    "",
    ".ts",
    ".tsx",
    ".js",
    ".mjs",
    "/index.ts",
    "/index.tsx",
    "/index.js",
  ];
  const SPECIFIER =
    /(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s+|\brequire\s*\(\s*)["']([^"']+)["']/g;
  function resolve(from: string, specifier: string): string | null {
    let base: string;
    if (specifier.startsWith(".")) base = join(dirname(from), specifier);
    else if (specifier.startsWith("recipe-website-common/"))
      base = `${SITE}/common/${specifier.slice("recipe-website-common/".length)}`;
    else if (specifier.startsWith("recipe-editor/"))
      base = `${SITE}/editor/${specifier.slice("recipe-editor/".length)}`;
    else if (specifier.startsWith("@/")) {
      const app = from.slice(SITE.length + 1).split("/")[0];
      base = `${SITE}/${app}/src/${specifier.slice(2)}`;
    } else return null; // a package
    for (const extension of EXTENSIONS) {
      const path = base + extension;
      if (existsSync(join(REPO, path)) && statSync(join(REPO, path)).isFile())
        return path;
    }
    return `unresolved:${base}`;
  }

  const importers = new Map<string, Set<string>>();
  const unresolved: string[] = [];
  for (const file of files) {
    const text = readFileSync(join(REPO, file), "utf8");
    for (const [, specifier] of text.matchAll(SPECIFIER)) {
      const target = resolve(file, specifier);
      if (target === null) continue;
      if (target.startsWith("unresolved:")) {
        unresolved.push(`${file}: ${specifier}`);
        continue;
      }
      if (!importers.has(target)) importers.set(target, new Set());
      importers.get(target)!.add(file);
    }
  }
  /** Every module that imports `start`, directly or not. */
  function reachers(start: string) {
    const seen = new Set<string>();
    const queue = [start];
    while (queue.length) {
      for (const importer of importers.get(queue.pop()!) ?? [])
        if (!seen.has(importer)) {
          seen.add(importer);
          queue.push(importer);
        }
    }
    return seen;
  }

  it("reads every import of the site's own modules", () => {
    expect(files.length).toBeGreaterThan(500);
    expect(unresolved).toEqual([]);
  });

  const guarded = (RULES as Array<Record<string, unknown>>).filter(
    (rule) => rule.importedFrom || rule.calledFrom,
  );

  it("guards every seam in shared code", () => {
    expect(guarded.map((rule) => rule.name)).toEqual([
      "the shopping page",
      "the shopping API",
      "the Make page",
      "the Make page's parts in Drinks and Holidays",
    ]);
  });

  for (const rule of guarded.filter((rule) => rule.importedFrom)) {
    it(`only ${rule.name} and what it names import ${rule.name}'s files`, () => {
      const match = rule.match as RegExp;
      const allowed = rule.importedFrom as RegExp[];
      const own = files.filter((file) => match.test(file));
      expect(own.length).toBeGreaterThan(0);
      const strays: string[] = [];
      for (const file of own)
        for (const importer of reachers(file))
          if (
            !match.test(importer) &&
            !allowed.some((pattern) => pattern.test(importer))
          )
            strays.push(`${importer} reaches ${file}`);
      expect(strays).toEqual([]);
    });
  }

  for (const rule of guarded.filter((rule) => rule.calledFrom)) {
    it(`only the callers ${rule.name} names fetch it`, () => {
      const { url, files: allowed } = rule.calledFrom as {
        url: string;
        files: RegExp[];
      };
      const callers = files.filter(
        (file) =>
          // This mapping names the URL itself.
          !file.endsWith("/scripts/playwright-affected.mjs") &&
          readFileSync(join(REPO, file), "utf8").includes(url),
      );
      expect(callers.length).toBeGreaterThan(0);
      expect(
        callers.filter(
          (file) => !allowed.some((pattern) => pattern.test(file)),
        ),
      ).toEqual([]);
    });
  }

  it("catches an importer from another page", () => {
    // `AddToShopping` is the recipe page's, so a seam that took it in
    // would fail the check above.
    const addToShopping = `${SITE}/common/components/ShoppingPage/AddToShopping.tsx`;
    expect([...reachers(addToShopping)]).toContain(
      `${SITE}/editor/src/app/(recipes)/recipe/[slug]/page.tsx`,
    );
  });
});
