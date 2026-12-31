// @vitest-environment node
//
// CI's workflows against what they lean on: the packages each suite may skip,
// the names the ship runner waits for, and the script that lets main's run end
// when its ship group already tested the commit.
import { execFileSync } from "node:child_process";
import {
  chmodSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const REPO = join(__dirname, "..");
const read = (path: string) => readFileSync(join(REPO, path), "utf8");
const playwright = read(".github/workflows/playwright.yml");

/** Each package's directory name, and the workspace packages it depends on. */
type Manifest = Record<"dependencies" | "devDependencies", object | undefined>;
function workspaceDeps(manifest: string) {
  const json = JSON.parse(read(manifest)) as Manifest;
  return Object.keys({ ...json.dependencies, ...json.devDependencies })
    .filter((name) => name.startsWith("@discontent/"))
    .map((name) => name.slice("@discontent/".length));
}
function uses(manifests: string[]) {
  const seen = new Set<string>();
  const queue = manifests.flatMap(workspaceDeps);
  while (queue.length) {
    const name = queue.pop()!;
    if (seen.has(name)) continue;
    seen.add(name);
    queue.push(...workspaceDeps(`packages/${name}/package.json`));
  }
  return seen;
}

/** The packages a filter in the `changes` job leaves out. */
function leftOut(filter: string) {
  const block = new RegExp(`^            ${filter}:\\n((?: {14}.*\\n)+)`, "m");
  const lines = block.exec(playwright)?.[1];
  expect(lines, filter).toBeDefined();
  return [...lines!.matchAll(/'!packages\/([^/]+)\/\*\*'/g)].map((m) => m[1]);
}

describe("the suites a package's change skips", () => {
  const SITES: Record<string, string[]> = {
    recipe: ["common", "editor", "export"].map(
      (app) => `websites/recipe-website/${app}/package.json`,
    ),
    portfolio: ["common", "editor", "export"].map(
      (app) => `websites/portfolio/${app}/package.json`,
    ),
    resume: ["websites/resume-builder/package.json"],
    todo: ["websites/todo/package.json"],
    articles: ["common", "editor", "export"].map(
      (app) => `websites/articles/${app}/package.json`,
    ),
    demo: ["packages/cms/demo/package.json"],
  };
  const packages = readdirSync(join(REPO, "packages"));

  for (const [filter, manifests] of Object.entries(SITES))
    it(`${filter}'s site uses none of the packages its filter leaves out`, () => {
      const used = uses(manifests);
      expect(used.size).toBeGreaterThan(0);
      for (const name of leftOut(filter)) {
        expect(packages, name).toContain(name);
        expect([...used], filter).not.toContain(name);
      }
    });

  it("skips the CMS demo for the component library, and never for the engine", () => {
    expect(leftOut("demo")).toContain("component-library");
    for (const filter of Object.keys(SITES))
      expect(leftOut(filter)).not.toContain("cms");
  });
});

describe("the ship runner's checks", () => {
  it("waits for workflows of these names, which run on its branches", () => {
    const { groupChecks, requiredChecks } = JSON.parse(
      read(".ship-runner.json"),
    ) as { groupChecks: string[]; requiredChecks: string[] };
    const checks = read(".github/workflows/lint.yml");
    const names = [checks, playwright].map(
      (text) => /^name: (.+)$/m.exec(text)?.[1],
    );
    expect(names.sort()).toEqual([...groupChecks].sort());
    expect(playwright).toContain(
      'branches: [main, playwright, "ship-queue/**"]',
    );
    for (const job of requiredChecks) expect(checks).toContain(`\n  ${job}:\n`);
  });
});

describe("ci-tested-in-queue.sh", () => {
  const SHA = "0123456789abcdef0123456789abcdef01234567";
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "ci-tested-"));
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  const run = (over: object = {}) => ({
    name: "Playwright Tests",
    head_sha: SHA,
    head_branch: "ship-queue/20261225t060315z",
    conclusion: "success",
    html_url: "https://example.com/run",
    ...over,
  });
  /** The script's `done`, with a `gh` that answers `runs` (or fails). */
  function done(runs: object[] | null) {
    // `gh api <path> --jq <filter>`, over a file.
    writeFileSync(
      join(dir, "gh"),
      runs
        ? `#!/bin/sh\nexec jq -r "$4" "${dir}/runs.json"\n`
        : "#!/bin/sh\necho 'HTTP 502' >&2\nexit 1\n",
    );
    chmodSync(join(dir, "gh"), 0o755);
    writeFileSync(
      join(dir, "runs.json"),
      JSON.stringify({ workflow_runs: runs ?? [] }),
    );
    writeFileSync(join(dir, "out"), "");
    execFileSync("bash", [join(REPO, "scripts/ci-tested-in-queue.sh")], {
      stdio: "pipe",
      env: {
        ...process.env,
        PATH: `${dir}:${process.env.PATH}`,
        GITHUB_REPOSITORY: "owner/repo",
        GITHUB_SHA: SHA,
        GITHUB_WORKFLOW: "Playwright Tests",
        GITHUB_OUTPUT: join(dir, "out"),
        GITHUB_STEP_SUMMARY: join(dir, "summary"),
      },
    });
    return readFileSync(join(dir, "out"), "utf8").trim();
  }

  it("says so when a ship group's run of this workflow is green on the commit", () => {
    expect(done([run({ name: "Checks" }), run()])).toBe("done=true");
  });

  it("tests the commit in every other case", () => {
    expect(done([])).toBe("done=false");
    expect(done([run({ name: "Checks" })])).toBe("done=false");
    expect(done([run({ head_branch: "main" })])).toBe("done=false");
    expect(done([run({ head_branch: "claude/ship-queue/x" })])).toBe(
      "done=false",
    );
    expect(done([run({ conclusion: "failure" })])).toBe("done=false");
    expect(done([run({ head_sha: "f".repeat(40) })])).toBe("done=false");
    expect(done(null)).toBe("done=false");
  });
});
