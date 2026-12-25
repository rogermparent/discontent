// Two pages side by side (docs/side-by-side.md): `lg:` and the rest are the
// window's width outside a pane and the pane's inside one, so each half of a
// split window is laid out by the room it has. One of the two left out, or at
// another width, and a page beside another is drawn for the whole window.

import { readFileSync } from "fs";
import { createRequire } from "module";
import { dirname, resolve } from "path";
import { pathToFileURL } from "url";
import { beforeAll, describe, expect, it } from "vitest";

const SITE = resolve("websites/recipe-website");
/* Tailwind is the apps' dependency, not the root's. */
const require = createRequire(resolve(SITE, "editor/package.json"));

/** Tailwind's own widths, and the recipe page's three columns. */
const WIDTHS = {
  sm: ">= 40rem",
  md: ">= 48rem",
  lg: ">= 64rem",
  xl: ">= 80rem",
  wide: ">= 100rem",
  "max-sm": "< 40rem",
  "max-lg": "< 64rem",
};

let css = "";
beforeAll(async () => {
  const { compile } = (await import(
    /* @vite-ignore */ pathToFileURL(require.resolve("tailwindcss")).href
  )) as typeof import("tailwindcss");
  const panes = readFileSync(
    resolve(SITE, "common/components/AppShell/panes.css"),
    "utf8",
  );
  const compiler = await compile(`@import "tailwindcss";\n${panes}`, {
    base: SITE,
    async loadStylesheet() {
      const path = require.resolve("tailwindcss/index.css");
      return {
        path,
        base: dirname(path),
        content: readFileSync(path, "utf8"),
      };
    },
  });
  css = compiler
    .build(Object.keys(WIDTHS).map((name) => `${name}:hidden`))
    .replace(/\s+/g, " ");
});

describe("a width in a class", () => {
  it.each(Object.entries(WIDTHS))(
    "%s: is the window's, and in a pane the pane's",
    (name, width) => {
      const own = `.${name}\\:hidden`;
      expect(css).toContain(
        `@media (width ${width}) { ${own}:where(:not([data-pane] *)) { display: none; } }`,
      );
      expect(css).toContain(
        `@container pane (width ${width}) { ${own} { display: none; } }`,
      );
      /* And nowhere else. */
      expect(css.split(own)).toHaveLength(3);
    },
  );

  it("both apps read them", () => {
    for (const app of ["editor", "export"]) {
      expect(
        readFileSync(resolve(SITE, app, "src/app/globals.css"), "utf8"),
      ).toContain("AppShell/panes.css");
    }
  });
});
