import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  BUILD_WISH_TEXT_MAX,
  BUILD_WISHES_MAX,
  COUNT_BOUNDS,
  PEOPLE_BOUNDS,
  SUGGEST_KINDS,
  wishWords,
} from "recipe-website-common/util/suggestCore";
import * as composer from "../websites/recipe-website/editor/controller/agent/askComposer";
import * as picker from "recipe-website-common/util/suggestPicker";

/*
 * 68s (Roger's f05): the Suggestions builder's core — the four kinds, the
 * bounds, the wish caps and `wishWords` — and its controls are one copy in
 * `common/` (`util/suggestCore.ts`, `components/SuggestControls`), which
 * the curator's Build it panel and the export's Suggestions both import.
 * This replaces 67b's drift test, which compared two copies. The guard
 * left: the export and `common/` import nothing from the editor, so the
 * static export never bundles the curator. It lives here, not under
 * `editor/controller/agent/`, so it never marks a change as a curator one.
 */

const SITE = path.join(__dirname, "../websites/recipe-website");

/** Every .ts/.tsx under `dir`, but no node_modules or build output. */
function sources(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if ([".next", "node_modules", "out"].includes(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...sources(full));
    else if (/\.tsx?$/.test(entry.name)) out.push(full);
  }
  return out;
}

/** The module specifiers a file imports or re-exports from. */
function specifiers(text: string): string[] {
  return [
    ...text.matchAll(
      /(?:\bfrom\s+|\bimport\s*\(\s*|\bimport\s+)["']([^"']+)["']/g,
    ),
  ].map((match) => match[1]);
}

/** A specifier that reaches into the editor: its package, or a path to it. */
function reachesEditor(file: string, specifier: string): boolean {
  if (specifier === "recipe-editor" || specifier.startsWith("recipe-editor/")) {
    return true;
  }
  if (!specifier.startsWith(".")) return false;
  const target = path.resolve(path.dirname(file), specifier);
  return target.startsWith(path.join(SITE, "editor") + path.sep);
}

describe("68s: the Suggestions core is one copy", () => {
  it("the curator's composer offers the core's own kinds, bounds and caps", () => {
    expect(composer.SUGGEST_KINDS).toBe(SUGGEST_KINDS);
    expect(composer.COUNT_BOUNDS).toBe(COUNT_BOUNDS);
    expect(composer.PEOPLE_BOUNDS).toBe(PEOPLE_BOUNDS);
    expect(composer.BUILD_WISHES_MAX).toBe(BUILD_WISHES_MAX);
    expect(composer.BUILD_WISH_TEXT_MAX).toBe(BUILD_WISH_TEXT_MAX);
    expect(composer.wishWords).toBe(wishWords);
  });

  it("the export's picker bounds a week, dishes and people by the core", () => {
    expect(picker.SUGGEST_BOUNDS.week).toBe(COUNT_BOUNDS.week);
    expect(picker.SUGGEST_BOUNDS.dishes).toBe(COUNT_BOUNDS.dishes);
    expect(picker.SUGGEST_BOUNDS.people).toMatchObject(PEOPLE_BOUNDS);
    /* No second copy of the kinds or the wish tidy. */
    expect("SUGGEST_KINDS" in picker).toBe(false);
    expect("wishWords" in picker).toBe(false);
  });

  it("the export and common import nothing from the editor", () => {
    const offending: string[] = [];
    for (const root of ["export/src", "common"]) {
      for (const file of sources(path.join(SITE, root))) {
        const text = readFileSync(file, "utf8");
        for (const specifier of specifiers(text)) {
          if (reachesEditor(file, specifier)) {
            offending.push(`${path.relative(SITE, file)}: ${specifier}`);
          }
        }
      }
    }
    expect(offending).toEqual([]);
  });

  it("finds an editor import when there is one", () => {
    const file = path.join(SITE, "export/src/suggest/SuggestApp.tsx");
    expect(
      reachesEditor(file, "recipe-editor/controller/agent/askComposer"),
    ).toBe(true);
    expect(
      reachesEditor(file, "../../../editor/controller/agent/askComposer"),
    ).toBe(true);
    expect(reachesEditor(file, "recipe-website-common/util/suggestCore")).toBe(
      false,
    );
    expect(specifiers('import { a } from "x";\nexport * from "y";')).toEqual([
      "x",
      "y",
    ]);
  });
});
