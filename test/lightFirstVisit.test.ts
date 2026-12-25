// @vitest-environment node
//
// What every page of the recipe sites downloads holds none of the search:
// the engine, cmdk and the palette are fetched the first time someone
// searches. One static import anywhere under the root layout undoes that
// without a sign, so this walks the imports.
import { existsSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { describe, expect, it } from "vitest";

const REPO = join(dirname(fileURLToPath(import.meta.url)), "..");
const SITE = join(REPO, "websites/recipe-website");
const EXTENSIONS = ["", ".ts", ".tsx", "/index.ts", "/index.tsx"];

/** What `file` imports as it loads: no `import type`, no `import()`. */
function staticImports(file: string): string[] {
  const source = ts.createSourceFile(
    file,
    readFileSync(file, "utf8"),
    ts.ScriptTarget.Latest,
  );
  const found: string[] = [];
  for (const statement of source.statements) {
    if (
      !ts.isImportDeclaration(statement) &&
      !ts.isExportDeclaration(statement)
    ) {
      continue;
    }
    const from = statement.moduleSpecifier;
    if (!from || !ts.isStringLiteral(from)) continue;
    if (ts.isExportDeclaration(statement)) {
      if (!statement.isTypeOnly) found.push(from.text);
      continue;
    }
    const clause = statement.importClause;
    const names = clause?.namedBindings;
    const onlyTypes =
      clause?.isTypeOnly ||
      (!!names &&
        !clause?.name &&
        ts.isNamedImports(names) &&
        names.elements.length > 0 &&
        names.elements.every((each) => each.isTypeOnly));
    if (!onlyTypes) found.push(from.text);
  }
  return found;
}

/** The site's own file `name` is, or `undefined` for a package. */
function resolve(from: string, name: string): string | undefined {
  const base = name.startsWith(".")
    ? join(dirname(from), name)
    : name.startsWith("@/")
      ? join(SITE, relative(SITE, from).split("/")[0], "src", name.slice(2))
      : name.startsWith("recipe-website-common/")
        ? join(SITE, "common", name.slice("recipe-website-common/".length))
        : name.startsWith("@discontent/component-library/")
          ? join(REPO, "packages", name.slice("@discontent/".length))
          : undefined;
  if (!base) return undefined;
  return EXTENSIONS.map((extension) => base + extension).find(
    (path) => existsSync(path) && statSync(path).isFile(),
  );
}

/** Every file and package `entry` brings, each with who imports it first. */
function brings(entry: string): Map<string, string> {
  const seen = new Map([[entry, ""]]);
  for (const file of seen.keys()) {
    if (!/\.tsx?$/.test(file)) continue;
    for (const name of staticImports(file)) {
      const target = resolve(file, name) ?? name;
      if (!seen.has(target)) seen.set(target, file);
    }
  }
  return new Map(
    [...seen].map(([path, by]) => [
      path.startsWith("/") ? relative(SITE, path) : path,
      by && relative(SITE, by),
    ]),
  );
}

const SEARCH = [
  "flexsearch",
  "cmdk",
  "common/components/CommandPalette/PaletteDialog.tsx",
  "common/components/SearchForm/SearchContext.tsx",
  "common/components/SearchForm/searchIndex.ts",
  "common/components/SearchForm/correction.ts",
];
const searchIn = (entry: string) => {
  const files = brings(join(SITE, entry));
  return SEARCH.filter((file) => files.has(file)).map(
    (file) => `${file}, imported by ${files.get(file)}`,
  );
};

describe("a first visit downloads no search", () => {
  it("the walk sees what a file brings", () => {
    const palette = brings(
      join(SITE, "common/components/CommandPalette/PaletteDialog.tsx"),
    );
    for (const file of SEARCH) expect([...palette.keys()]).toContain(file);
    /* And the opener is under the providers, its dialog only in `import()`. */
    expect([
      ...brings(
        join(SITE, "common/components/AppLayout/AppProviders.tsx"),
      ).keys(),
    ]).toContain("common/components/CommandPalette/index.tsx");
  });

  it.each([
    "common/components/AppLayout/AppProviders.tsx",
    "common/components/AppLayout/nav.tsx",
    "export/src/app/layout.tsx",
  ])("%s", (entry) => {
    expect(searchIn(entry)).toEqual([]);
  });

  /* The pages people land on. `/search` is the one that brings it. */
  it.each([
    "common/components/View/index.tsx",
    "common/components/Homepage/index.tsx",
    "common/components/TagPage/Board.tsx",
    "common/components/MakePage/index.tsx",
    "common/components/BookmarksPage/index.tsx",
    "common/components/GroupDetailPage/PlanPage.tsx",
    "export/src/suggest/SuggestApp.tsx",
  ])("%s", (entry) => {
    expect(searchIn(entry)).toEqual([]);
  });
});
