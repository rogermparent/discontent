// @vitest-environment node
//
// The save check (`editor/scripts/save-check.mjs`), without a build to run it
// on: that it writes in the copy it made and nowhere else, how it reads a
// page's form, and what it counts as a change. CI runs the whole check on the
// production build it makes (`playwright.yml`, "Recipe build").

import { spawnSync } from "node:child_process";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  fieldsApart,
  makeCopy,
  openCopy,
  pageText,
  pickRecipes,
  readForm,
} from "../websites/recipe-website/editor/scripts/saveCheck.mjs";

const repo = resolve(__dirname, "..");
const { parse } = createRequire(
  join(repo, "websites/recipe-website/editor/package.json"),
)("parse5");

let root: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "save-check-test-"));
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

describe("the copy", () => {
  it("refuses a folder it did not make", async () => {
    const real = join(root, "recipe-content");
    mkdirSync(real);
    writeFileSync(join(real, "recipe.json"), "{}");
    const copy = openCopy(real, "an id it was given");
    await expect(copy.inside("recipe.json")).rejects.toThrow(/not the copy/);
    await expect(copy.folder("content")).rejects.toThrow(/not the copy/);
    await expect(copy.remove()).rejects.toThrow(/not the copy/);
    expect(readdirSync(real)).toEqual(["recipe.json"]);
  });

  it("refuses another run's copy, and one with no id", async () => {
    const [one, two] = [await makeCopy(root), await makeCopy(root)];
    await expect(openCopy(one.root, two.id).remove()).rejects.toThrow(
      /not the copy/,
    );
    await expect(openCopy(root, "").inside("a")).rejects.toThrow(
      /not the copy/,
    );
    expect(existsSync(one.root)).toBe(true);
  });

  it("refuses a path that leads out of it, through a link too", async () => {
    const copy = await makeCopy(root);
    const outside = join(root, "outside");
    mkdirSync(outside);
    symlinkSync(outside, join(copy.root, "link"));
    for (const path of ["..", "../outside", outside, "link", "link/new/a"]) {
      await expect(copy.inside(path)).rejects.toThrow(/outside the copy/);
    }
    expect(await copy.inside("content/new")).toBe(
      join(copy.root, "content/new"),
    );
  });

  it("removes itself, and not what a link in it points at", async () => {
    const copy = await makeCopy(root);
    const kept = join(root, "node_modules");
    mkdirSync(kept);
    writeFileSync(join(kept, "library.js"), "");
    symlinkSync(kept, join(copy.root, "node_modules"));
    await copy.remove();
    expect(existsSync(copy.root)).toBe(false);
    expect(readdirSync(kept)).toEqual(["library.js"]);
  });

  it("is not made inside the recipes", async () => {
    await expect(makeCopy(root, { apartFrom: [root] })).rejects.toThrow(
      /TMPDIR/,
    );
    expect(readdirSync(root)).toEqual([]);
  });
});

describe("a page's form", () => {
  const page = parse(`<!doctype html><title>Edit</title>
    <form><input name="q" value="another form"></form>
    <form id="recipe-form">
      <input type="hidden" name="description" value="Good &amp; plain">
      <input name="empty">
      <textarea name="text">\nTwo\nlines</textarea>
      <select name="unit"><option value="g">grams</option><option selected value="oz">ounces</option></select>
      <input type="checkbox" name="off"><input type="checkbox" name="on" checked>
      <input type="radio" name="size" value="s"><input type="radio" name="size" value="l" checked>
      <input name="disabled" value="x" disabled>
      <fieldset disabled><input name="in-disabled" value="x"></fieldset>
      <input type="file" name="photo"><input value="no name">
      <button name="save-as" value="new">Save as new</button>
    </form>
    <input name="beside" value="1" form="recipe-form">
    <script>"hidden words"</script>`);
  const byId = (id: string) => (attribute: (name: string) => string) =>
    attribute("id") === id;

  it("is read as a browser would send it", () => {
    const fields = readForm(page, byId("recipe-form"))!;
    const photo = fields.find(([name]) => name === "photo")![1] as File;
    expect([photo.name, photo.size]).toEqual(["", 0]);
    expect(fields.filter(([name]) => name !== "photo")).toEqual([
      ["description", "Good & plain"],
      ["empty", ""],
      ["text", "Two\nlines"],
      ["unit", "oz"],
      ["on", "on"],
      ["size", "l"],
      ["beside", "1"],
    ]);
  });

  it("is undefined when the page has none", () => {
    expect(readForm(page, byId("login"))).toBeUndefined();
  });

  it("is apart from the words a reader sees", () => {
    expect(pageText(page)).toContain("Edit");
    expect(pageText(page)).not.toContain("hidden words");
  });
});

describe("what a save changed", () => {
  const recipe = {
    name: "Rolls",
    tags: ["breads"],
    ingredients: [{ ingredient: "flour" }],
    instructions: [{ name: "", text: "Bake." }],
  };

  it("is nothing when the form only wrote blanks", () => {
    expect(
      fieldsApart(recipe, {
        ...recipe,
        tags: ["bread"],
        instructions: [{ text: "Bake." }],
        recipeYield: "",
        prepTime: 0,
      }),
    ).toEqual([]);
  });

  it("counts a timeline's start of 0 as no start, and any other as a change", () => {
    const from = (start?: number) => ({
      ...recipe,
      timelines: [
        {
          note: "Bake",
          events: [{ name: "Chill", defaultLength: 0 }],
          ...(start === undefined ? {} : { default_offset: start }),
        },
      ],
    });
    const zero = from(0);
    expect(fieldsApart(zero, from())).toEqual([]);
    expect(fieldsApart(from(), zero)).toEqual([]);
    expect(zero).toEqual(from(0));
    expect(fieldsApart(from(30), from())).toEqual(["timelines"]);
    expect(fieldsApart(from(30), zero)).toEqual(["timelines"]);
  });

  it("names what was dropped or altered, never its value", () => {
    expect(
      fieldsApart(
        { ...recipe, notes: ["Keeps."], prepTime: 5 },
        { ...recipe, tags: [], ingredients: [], prepTime: 0 },
      ),
    ).toEqual(["ingredients", "notes", "prepTime", "tags"]);
  });
});

it("copies the recipes that use the most fields", () => {
  const recipes: [string, object][] = [
    ["plain", { name: 1 }],
    ["rich", { name: 1, drink: 1, notes: 1 }],
    ["video", { name: 1, video: 1 }],
  ];
  expect(pickRecipes(recipes, 2)).toEqual(["rich", "video"]);
  expect(pickRecipes(recipes, 9)).toHaveLength(3);
});

describe("the update commands", () => {
  function stub(name: string, body: string) {
    mkdirSync(join(root, "bin"), { recursive: true });
    writeFileSync(join(root, "bin", name), `#!/usr/bin/env bash\n${body}\n`);
    chmodSync(join(root, "bin", name), 0o755);
  }
  const run = (script: string, ...args: string[]) =>
    spawnSync("bash", [join(repo, "scripts", script), ...args], {
      encoding: "utf8",
      env: {
        ...process.env,
        HOME: root,
        DEPLOY_CONFIG: join(root, "none"),
        CALLS: join(root, "calls"),
        PATH: `${join(root, "bin")}:${process.env.PATH}`,
      },
    });
  const calls = () => readFileSync(join(root, "calls"), "utf8");

  it("give the workstation's check the recipes to read", () => {
    mkdirSync(join(root, ".config/recipe-deploy"), { recursive: true });
    writeFileSync(
      join(root, ".config/recipe-deploy/workstation.env"),
      "CONTENT_DIRECTORY=/recipes\n",
    );
    stub("node", `echo "$*" >> "$CALLS"; exit 1`);
    expect(run("workstation-editor.sh", "save-check").status).toBe(1);
    expect(calls()).toMatch(/scripts\/save-check\.mjs --recipes \/recipes$/m);
  });

  it("run the Pi's in a container that can reach nothing", () => {
    stub(
      "ssh",
      `echo "$*" >> "$CALLS"
case "$*" in *"container inspect"*) echo abc1234 ;; *"docker run"*) exit 1 ;; esac`,
    );
    expect(run("deploy-pi.sh", "--save-check").status).toBe(1);
    const started = calls().slice(calls().indexOf("docker run"));
    expect(started).toContain("--network none");
    expect(started).toContain("-v ~/recipes:/recipes:ro recipe-editor:abc1234");
    expect(started.match(/ -v /g)).toHaveLength(1);
    expect(started).not.toMatch(/--env-file|\.env/);
  });

  describe("in a deploy", () => {
    function deploy(exit: number) {
      writeFileSync(join(root, "none"), "PI_TOKEN=x\n");
      stub("docker", "echo sha256:0123456789abcdef");
      for (const name of ["scp", "curl", "sleep"]) stub(name, ":");
      stub(
        "ssh",
        `echo "$*" >> "$CALLS"
case "$*" in *"docker run"*) exit ${exit} ;; esac`,
      );
      return run("deploy-pi.sh", "--allow-dirty");
    }

    it("come before the switch, on the new image", () => {
      expect(deploy(0).stdout).toContain("Deployed recipe-editor:");
      const [check, start] = [/docker run .*save-check/s, /run\.sh \S+/].map(
        (what) => calls().search(what),
      );
      expect(check).toBeGreaterThan(-1);
      expect(start).toBeGreaterThan(check);
    });

    it.each([
      [1, "saving a recipe does not work"],
      [125, "could not run (exit 125)"],
    ])("leave the Pi as it is on exit %i", (exit, said) => {
      const result = deploy(exit);
      expect(result.status).toBe(1);
      expect(result.stdout).toContain(said);
      expect(result.stderr).toContain("not switched");
      expect(calls()).not.toMatch(/run\.sh|docker stop/);
    });
  });
});
