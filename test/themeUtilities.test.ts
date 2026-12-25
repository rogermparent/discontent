// What the colour classes come out as once Tailwind has read styles/theme.css:
// `text-destructive` is the red made for words, every other red the buttons'
// (`--text-color-*` is looked up before `--color-*`, which is Tailwind's rule
// and not this repo's, so an update could move it), and the house focus ring
// is full strength in the shared controls.

import { readdirSync, readFileSync } from "fs";
import { createRequire } from "module";
import { dirname, join, resolve } from "path";
import { pathToFileURL } from "url";
import { beforeAll, describe, expect, it } from "vitest";

const LIBRARY = resolve("packages/component-library");
/* Tailwind is the apps' dependency, not the root's. */
const require = createRequire(
  resolve("websites/recipe-website/editor/package.json"),
);

let css = "";
/** The declarations of one class. */
const rule = (selector: string) => {
  const start = css.indexOf(`${selector} {`);
  expect(start, selector).toBeGreaterThan(-1);
  return css.slice(start, css.indexOf("}", start));
};

beforeAll(async () => {
  const { compile } = (await import(
    /* @vite-ignore */ pathToFileURL(require.resolve("tailwindcss")).href
  )) as typeof import("tailwindcss");
  const theme = readFileSync(join(LIBRARY, "styles/theme.css"), "utf8");
  const compiler = await compile(`@import "tailwindcss";\n${theme}`, {
    base: LIBRARY,
    async loadStylesheet() {
      const path = require.resolve("tailwindcss/index.css");
      return {
        path,
        base: dirname(path),
        content: readFileSync(path, "utf8"),
      };
    },
  });
  css = compiler.build([
    "text-destructive",
    "bg-destructive",
    "border-destructive",
  ]);
});

describe("the reds", () => {
  it("paints words with the red made for words", () => {
    expect(rule(".text-destructive")).toContain(
      "color: var(--destructive-text)",
    );
  });

  it("keeps the red of fills and edges", () => {
    expect(rule(".bg-destructive")).toContain(
      "background-color: var(--destructive)",
    );
    expect(rule(".border-destructive")).toContain(
      "border-color: var(--destructive)",
    );
  });
});

describe("the house focus ring", () => {
  it("is full strength in every shared control", () => {
    const files = readdirSync(join(LIBRARY, "components"), {
      recursive: true,
      encoding: "utf8",
    }).filter((name) => name.endsWith(".tsx"));
    expect(files.length).toBeGreaterThan(20);
    const faint = files.filter((name) =>
      /(focus[\w/-]*\]?|aria-invalid(=true\]\])?):(ring|outline)-(ring|destructive)\/\d+/.test(
        readFileSync(join(LIBRARY, "components", name), "utf8"),
      ),
    );
    expect(faint).toEqual([]);
  });
});
