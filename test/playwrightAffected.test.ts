// @vitest-environment node
//
// 66t2: the Recipe Playwright specs a pull request's changes reach
// (`editor/scripts/playwright-affected.mjs`).
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { describe, expect, it } from "vitest";

import {
  MAX_SHARDS,
  FULL,
  MS_PER_SHARD,
  PROSE,
  PR_SHARDS,
  RULES,
  affectedSpecs,
  prMarks,
  runShards,
  shardCount,
  shipReady,
} from "../websites/recipe-website/editor/scripts/playwright-affected.mjs";
import {
  listSpecFiles,
  readTimings,
} from "../websites/recipe-website/editor/scripts/playwright-shards.mjs";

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
  "tests/whats-new.spec.ts": 'await page.goto("/settings/whats-new");',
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

  it("runs one spec for a What's new line, which any pull request may add", () => {
    const line = "websites/recipe-website/whats-new/tick-a-line.txt";
    expect(affected(line)).toMatchObject({
      full: false,
      specs: ["tests/whats-new.spec.ts"],
    });
    expect(affected("websites/recipe-website/whats-new/README.md")).toEqual(
      expect.objectContaining({ full: false, specs: [] }),
    );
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
  const min = 60_000;
  /** `n` specs of `each` minutes, as specs and their weights. */
  const run = (minutes: number[]) => {
    const weights = Object.fromEntries(
      minutes.map((m, i) => [`tests/${i}.spec.ts`, m * min]),
    );
    return [Object.keys(weights), weights] as const;
  };
  /** The same total spread over ten specs. */
  const spread = (total: number) => run(Array(10).fill(total / 10));

  it("takes one shard per MS_PER_SHARD (10 min) of recorded time, rounded up (68t, t14)", () => {
    expect(MS_PER_SHARD).toBe(10 * min);
    const table: [number, number][] = [
      [0.5, 1],
      [8.3, 1], // the curator's seam: one shard, as before
      [10, 1],
      [10.1, 2],
      [11, 2], // the shopping seam: two, where 67t ran one
      [11.75, 2], // /make
      [12.8, 2], // the Make parts in Drinks and Holidays
      [13, 2],
      [20, 2],
      [20.1, 3],
    ];
    for (const [total, shards] of table)
      expect([total, shardCount(...spread(total))]).toEqual([total, shards]);
  });

  it("never takes more shards than spec files, which a shard can't split", () => {
    expect(shardCount(...run([15]))).toBe(1);
    expect(shardCount(...run([15, 15]))).toBe(2);
    expect(shardCount(...run([0.5, 25]))).toBe(2);
  });

  it("never takes more than a pull request's whole suite", () => {
    expect(shardCount(...spread(100))).toBe(PR_SHARDS);
    expect(shardCount(...spread(100), 2)).toBe(2);
    expect(PR_SHARDS).toBeLessThanOrEqual(MAX_SHARDS);
  });

  it("weighs a spec with no recorded time at the median", () => {
    const [, weights] = run([1, 2, 30]);
    expect(shardCount(["tests/new.spec.ts"], weights)).toBe(1);
    // Two known specs of 6 min and one new one weighed at the median (6).
    const [specs, six] = run([6, 6]);
    expect(shardCount([...specs, "tests/new.spec.ts"], six)).toBe(2);
  });

  it("runs main's and ship's whole suite on six shards, a pull request's on PR_SHARDS (68t, t12)", () => {
    const whole = { full: true, reason: "a push to main" };
    expect(runShards(whole, {})).toBe(MAX_SHARDS);
    expect(MAX_SHARDS).toBe(6);
    expect(runShards(whole, {}, { pr: true })).toBe(PR_SHARDS);
    const [specs, weights] = spread(12);
    expect(
      runShards({ full: false, specs, reasons: {} }, weights, { pr: true }),
    ).toBe(2);
  });

  it("reads a Ship: ready line by the ship runner's rule (68 t17)", () => {
    expect(shipReady("Ship: ready")).toBe(true);
    expect(
      shipReady("Why: faster\r\n\r\nShip: ready\r\nShip-Deploy: none"),
    ).toBe(true);
    // The runner's rule: any case, spaces around the colon and at either
    // end.
    expect(shipReady("  ship :  READY  ")).toBe(true);
    expect(shipReady("Ship: ready now")).toBe(false);
    expect(shipReady("Ship-Gate: quick")).toBe(false);
    expect(shipReady("Don't put `Ship: ready` in this body.")).toBe(false);
    expect(shipReady("")).toBe(false);
    expect(shipReady(null)).toBe(false);
    expect(shipReady(undefined)).toBe(false);
  });

  it("runs a PR marked to ship on six shards, by label or body line (68 t17)", () => {
    const label = (...names: string[]) => names.map((name) => ({ name }));
    const body = "Faster tags.\n\nShip: ready\n";
    expect(prMarks({ labels: label("ship") })).toEqual({
      reason: "the PR is labelled ship",
      pr: false,
    });
    expect(prMarks({ labels: [], body })).toEqual({
      reason: "the PR body says Ship: ready",
      pr: false,
    });
    // The body line wins over `full-e2e`, as the label does.
    expect(prMarks({ labels: label("full-e2e"), body })?.pr).toBe(false);
    expect(prMarks({ labels: label("full-e2e"), body: "" })).toEqual({
      reason: "the PR is labelled full-e2e",
      pr: true,
    });
    expect(prMarks({ labels: label("ship-failed"), body: "Ship: soon" })).toBe(
      null,
    );
    expect(prMarks({})).toBe(null);
    // As `gh pr view --json labels,body` prints it.
    const marks = prMarks(
      JSON.parse(JSON.stringify({ labels: [], body: "x\nShip: ready" })),
    );
    expect(marks).not.toBe(null);
    const whole = { full: true, reason: marks!.reason };
    expect(runShards(whole, {}, { pr: marks!.pr })).toBe(MAX_SHARDS);
    expect(runShards(whole, {}, { pr: true })).toBe(PR_SHARDS);
  });

  it("splits today's 11–13 min seams over two shards and keeps the curator's on one", () => {
    // On the committed timings. A timings refresh can move a seam across
    // 10 min; then update this table, not `MS_PER_SHARD`, unless the
    // seam's share of the suite really moved.
    const weights = readTimings().files;
    const real = listSpecFiles();
    const seams: [string, number][] = [
      [`${EDITOR}/controller/agent/loop.ts`, 1],
      [`${EDITOR}/src/app/(recipes)/shopping/page.tsx`, 2],
      [`${EDITOR}/src/app/(recipes)/make/page.tsx`, 2],
      [
        "websites/recipe-website/common/components/MakePage/MakeQuestion.tsx",
        2,
      ],
    ];
    for (const [path, shards] of seams) {
      const result = affectedSpecs([path]);
      expect(result.full).toBe(false);
      if (result.full) continue;
      expect(result.specs.every((spec) => real.includes(spec))).toBe(true);
      expect([path, shardCount(result.specs, weights)]).toEqual([path, shards]);
    }
  });
});

// 67t: a seam in shared code says who may reach its files, and this holds it
// to that against the source. The graph is every module in the recipe site,
// read by TypeScript's own import scanner (static, dynamic, `require`,
// re-exports and type imports), through `recipe-website-common`,
// `recipe-editor`, `recipe-website`, `@/` and relative specifiers.
describe("the seams' reach", () => {
  const REPO = join(dirname(fileURLToPath(import.meta.url)), "..");
  const SITE = "websites/recipe-website";
  const COMMON = `${SITE}/common/`;
  /** Not the site's own: dependencies, builds, reports. */
  const SKIP =
    /^(node_modules|\.next|out|\.turbo|coverage|playwright-report|blob-report|test-results)$/;
  /** The suites' data directories (`test-content`, `test-workers`, …). */
  const DATA = /^websites\/recipe-website\/(editor|export)\/test-[a-z-]+$/;
  const CODE = /\.(ts|tsx|mts|cts|js|jsx|mjs|cjs)$/;

  /** Every file under `dir`, past no symlink (`editor/content` is one). */
  function walk(dir: string, out: string[]) {
    for (const entry of readdirSync(join(REPO, dir), { withFileTypes: true })) {
      const path = `${dir}/${entry.name}`;
      if (entry.isSymbolicLink()) continue;
      if (entry.isDirectory()) {
        if (!SKIP.test(entry.name) && !DATA.test(path)) walk(path, out);
      } else if (entry.isFile()) out.push(path);
    }
    return out;
  }
  const all = walk(SITE, []);
  const code = all.filter((file) => CODE.test(file));

  const EXTENSIONS = [
    "",
    ".ts",
    ".tsx",
    ".mts",
    ".cts",
    ".js",
    ".jsx",
    ".mjs",
    "/index.ts",
    "/index.tsx",
    "/index.js",
    "/index.jsx",
    "/index.mjs",
  ];
  /** An npm package (scoped or not, with a subpath) or a Node builtin. */
  const PACKAGE =
    /^(node:)?(@[a-z0-9~][a-z0-9._~-]*\/)?[a-z0-9~][a-z0-9._~-]*(\/\S+)?$/;
  const WORKSPACE: Array<[RegExp, string]> = [
    [/^recipe-website-common(?=\/|$)/, `${SITE}/common`],
    [/^recipe-editor(?=\/|$)/, `${SITE}/editor`],
    [/^recipe-website(?=\/|$)/, `${SITE}/export`],
  ];

  /** The module `specifier` names, `null` for a package, or why not. */
  function resolve(
    from: string,
    specifier: string,
  ): { path: string } | null | { problem: string } {
    let base: string | undefined;
    if (specifier.startsWith(".")) base = join(dirname(from), specifier);
    else if (specifier.startsWith("@/")) {
      const app = from.slice(SITE.length + 1).split("/")[0];
      base = `${SITE}/${app}/src/${specifier.slice(2)}`;
    } else
      for (const [prefix, dir] of WORKSPACE)
        if (prefix.test(specifier)) {
          base = specifier.replace(prefix, dir);
          break;
        }
    // `next-env.d.ts` names Next's generated types under `.next/`.
    if (base?.includes("/.next/")) return null;
    if (base === undefined) {
      if (specifier.startsWith("recipe-") || !PACKAGE.test(specifier))
        return { problem: `not a module or a package: ${specifier}` };
      return null;
    }
    for (const extension of EXTENSIONS) {
      const path = base + extension;
      if (existsSync(join(REPO, path)) && statSync(join(REPO, path)).isFile())
        return { path };
    }
    return { problem: `does not resolve: ${specifier}` };
  }

  const importers = new Map<string, Set<string>>();
  const problems: string[] = [];
  for (const file of code) {
    const text = readFileSync(join(REPO, file), "utf8");
    for (const { fileName } of ts.preProcessFile(text, true, true)
      .importedFiles) {
      const target = resolve(file, fileName);
      if (target === null) continue;
      if ("problem" in target) {
        problems.push(`${file}: ${target.problem}`);
        continue;
      }
      if (!importers.has(target.path)) importers.set(target.path, new Set());
      importers.get(target.path)!.add(file);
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

  type Rule = {
    name: string;
    match: RegExp;
    importedFrom?: RegExp[];
    calledFrom?: { url: string; files: RegExp[] };
  };
  const rules = RULES as Rule[];

  /** Who reaches a file of `rule` that it doesn't allow. */
  function importStrays(rule: Pick<Rule, "match" | "importedFrom">) {
    const allowed = rule.importedFrom ?? [];
    const own = code.filter((file) => rule.match.test(file));
    const strays: string[] = [];
    for (const file of own)
      for (const importer of reachers(file))
        if (
          !rule.match.test(importer) &&
          !allowed.some((pattern) => pattern.test(importer))
        )
          strays.push(`${importer} reaches ${file}`);
    return { own, strays };
  }

  /** A file naming the URL, or a module reaching one, that isn't allowed. */
  function callerStrays(rule: Pick<Rule, "match" | "calledFrom">) {
    const { url, files: allowed } = rule.calledFrom!;
    const callers = code.filter(
      (file) =>
        // This mapping names the URL itself.
        !file.endsWith("/scripts/playwright-affected.mjs") &&
        readFileSync(join(REPO, file), "utf8").includes(url),
    );
    const strays = new Set<string>();
    for (const caller of callers)
      for (const file of [caller, ...reachers(caller)])
        if (
          !rule.match.test(file) &&
          !allowed.some((pattern) => pattern.test(file))
        )
          strays.add(file === caller ? file : `${file} reaches ${caller}`);
    return { callers, strays: [...strays] };
  }

  it("reads every import of the site's own modules", () => {
    expect(code.length).toBeGreaterThan(1000);
    expect(code).toContain(`${SITE}/export/public/sw.js`);
    expect(problems).toEqual([]);
    // A comment with a quoted word once swallowed this import.
    expect([
      ...(importers.get(`${SITE}/common/components/MakePage/kinds.ts`) ?? []),
    ]).toContain(`${SITE}/editor/controller/ask/urls.ts`);
  });

  it("guards every rule that reaches into common/", () => {
    for (const rule of rules)
      if (all.some((file) => file.startsWith(COMMON) && rule.match.test(file)))
        expect(rule.importedFrom, rule.name).toBeDefined();
  });

  it("leaves each file FULL carves out of common/ to a guarded rule or to none", () => {
    const carved = all.filter(
      (file) =>
        file.startsWith(COMMON) &&
        !PROSE.test(file) &&
        !FULL.some(([pattern]: [RegExp]) => pattern.test(file)),
    );
    expect(carved.length).toBeGreaterThan(0);
    for (const file of carved) {
      const rule = rules.find((candidate) => candidate.match.test(file));
      if (rule)
        expect(rule.importedFrom, `${file}: ${rule.name}`).toBeDefined();
    }
  });

  for (const rule of rules.filter((rule) => rule.importedFrom)) {
    it(`only ${rule.name} and what it names import ${rule.name}'s files`, () => {
      const { own, strays } = importStrays(rule);
      expect(own.length).toBeGreaterThan(0);
      expect(strays).toEqual([]);
    });
  }

  for (const rule of rules.filter((rule) => rule.calledFrom)) {
    it(`only the callers ${rule.name} names, and what reaches them, fetch it`, () => {
      const { callers, strays } = callerStrays(rule);
      expect(callers.length).toBeGreaterThan(0);
      expect(strays).toEqual([]);
    });
  }

  it("fails a seam that another page imports", () => {
    const { strays } = importStrays({
      match: /ShoppingPage\/AddToShopping\.tsx$/,
      importedFrom: [/^websites\/recipe-website\/export\//],
    });
    expect(strays).toContain(
      `${SITE}/editor/src/app/(recipes)/recipe/[slug]/page.tsx reaches ${SITE}/common/components/ShoppingPage/AddToShopping.tsx`,
    );
  });

  it("fails an API seam that a caller it doesn't name fetches", () => {
    const { strays } = callerStrays({
      match: /^websites\/recipe-website\/editor\/src\/app\/api\/shopping\//,
      calledFrom: {
        url: "/api/shopping",
        files: [
          /^websites\/recipe-website\/editor\/src\/app\/\(recipes\)\/shopping\//,
        ],
      },
    });
    expect(strays).toContain(
      `${SITE}/common/components/ShoppingPage/index.tsx reaches ${SITE}/common/util/shoppingOutboxSync.ts`,
    );
  });
});
