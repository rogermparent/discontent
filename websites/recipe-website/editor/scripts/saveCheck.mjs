/*
 * What `save-check.mjs` is made of that needs no server: reading a form out of
 * a page, comparing a recipe before and after, choosing which recipes to copy,
 * and the copy itself, which nothing here writes outside of.
 */
import { randomBytes } from "node:crypto";
import {
  mkdir,
  mkdtemp,
  readFile,
  realpath,
  rm,
  writeFile,
} from "node:fs/promises";
import { join, resolve, sep } from "node:path";
import { isDeepStrictEqual } from "node:util";

/** The file that says a folder is a copy this run made: its id, nothing else. */
const MARKER = ".recipe-save-check";

const isWithin = (path, folder) =>
  path === folder || path.startsWith(folder + sep);

/**
 * A new temporary folder and the only door to it. `inside(…)` answers a path in
 * it, and throws for a folder without this run's marker or a path that leads
 * out of it (a link counts as where it goes).
 */
export async function makeCopy(parent, { apartFrom = [] } = {}) {
  const real = await realpath(parent);
  for (const folder of apartFrom) {
    if (isWithin(real, await realpath(folder))) {
      throw new Error(
        "the temporary folder is inside the recipes or the editor; set TMPDIR to another",
      );
    }
  }
  const root = await mkdtemp(join(real, "recipe-save-check-"));
  const id = randomBytes(16).toString("hex");
  await writeFile(join(root, MARKER), id, { flag: "wx" });
  return openCopy(root, id);
}

/** The copy at `root`, for whoever holds its id. */
export function openCopy(root, id) {
  async function assertOurs() {
    const marker = await readFile(join(root, MARKER), "utf8").catch(() => "");
    if (!id || marker !== id) {
      throw new Error("refused: that folder is not the copy this check made");
    }
  }
  /** The nearest part of `path` that exists, with its links followed. */
  async function landing(path) {
    for (let at = path; ; at = resolve(at, "..")) {
      const found = await realpath(at).catch(() => undefined);
      if (found) return found;
    }
  }
  async function inside(...parts) {
    await assertOurs();
    const path = resolve(root, ...parts);
    if (
      !isWithin(path, root) ||
      !isWithin(await landing(path), await realpath(root))
    ) {
      throw new Error("refused: that path is outside the copy");
    }
    return path;
  }
  return {
    root,
    id,
    inside,
    async folder(...parts) {
      const path = await inside(...parts);
      await mkdir(path, { recursive: true });
      return path;
    },
    /** Removes the copy; a link in it goes, never what it points at. */
    async remove() {
      await assertOurs();
      await rm(root, { recursive: true, force: true, maxRetries: 5 });
    },
  };
}

const attribute = (node, name) =>
  node.attrs?.find((attr) => attr.name === name)?.value;

function* nodesOf(node) {
  yield node;
  for (const child of node.childNodes ?? []) yield* nodesOf(child);
}

const textOf = (node) =>
  [...nodesOf(node)]
    .filter((child) => child.nodeName === "#text")
    .map((child) => child.value)
    .join("");

/** The page's words, without its scripts: what a reader of it could see. */
export function pageText(document) {
  const hidden = new Set(["script", "style", "template", "noscript"]);
  const words = (node) =>
    hidden.has(node.nodeName)
      ? ""
      : node.nodeName === "#text"
        ? node.value
        : (node.childNodes ?? []).map(words).join(" ");
  return words(document).replace(/\s+/g, " ");
}

/**
 * What a browser would send for the form `matches` picks, as `[name, value]`
 * pairs in the page's order. Undefined when the page has no such form.
 */
export function readForm(document, matches) {
  const nodes = [...nodesOf(document)];
  const form = nodes.find(
    (node) =>
      node.nodeName === "form" && matches((name) => attribute(node, name)),
  );
  if (!form) return undefined;
  const id = attribute(form, "id");
  const within = new Set(nodesOf(form));
  const off = new Set(
    nodes
      .filter(
        (node) =>
          node.nodeName === "fieldset" &&
          attribute(node, "disabled") !== undefined,
      )
      .flatMap((node) => [...nodesOf(node)]),
  );
  const fields = [];
  for (const node of nodes) {
    const name = attribute(node, "name");
    const owner = attribute(node, "form");
    if (!name || !(owner === undefined ? within.has(node) : owner === id))
      continue;
    if (off.has(node) || attribute(node, "disabled") !== undefined) continue;
    if (node.nodeName === "textarea") fields.push([name, textOf(node)]);
    if (node.nodeName === "select") {
      const options = [...nodesOf(node)].filter(
        (child) => child.nodeName === "option",
      );
      const chosen =
        options.find((option) => attribute(option, "selected") !== undefined) ??
        options[0];
      if (chosen)
        fields.push([name, attribute(chosen, "value") ?? textOf(chosen)]);
    }
    if (node.nodeName !== "input") continue;
    const type = attribute(node, "type")?.toLowerCase();
    if (["submit", "button", "reset", "image"].includes(type)) continue;
    if (type === "file") fields.push([name, new File([], "")]);
    else if (type !== "checkbox" && type !== "radio")
      fields.push([name, attribute(node, "value") ?? ""]);
    else if (attribute(node, "checked") !== undefined)
      fields.push([name, attribute(node, "value") ?? "on"]);
  }
  return fields;
}

const BLANK = [undefined, null, ""];
const TIMES = ["prepTime", "cookTime", "totalTime"];

/** `value` without its blank parts, at any depth. */
function withoutBlanks(value) {
  if (Array.isArray(value)) return value.map(withoutBlanks);
  if (value === null || typeof value !== "object") return value;
  return Object.fromEntries(
    Object.entries(value)
      .filter(([, part]) => !BLANK.includes(part))
      .map(([name, part]) => [name, withoutBlanks(part)]),
  );
}

/**
 * The names of the fields two recipes don't share, never their values.
 *
 * The form writes a field nobody filled in as blank and a time as 0, and drops
 * a step's blank name and a timeline's start of 0; none of that is a change. Nor
 * is a tag stored under its term's own name, so tags are counted.
 */
export function fieldsApart(before, after) {
  const plain = (recipe) => {
    const { tags, ...rest } = withoutBlanks(recipe);
    for (const time of TIMES) if (rest[time] === 0) delete rest[time];
    for (const timeline of rest.timelines ?? []) {
      if (timeline.default_offset === 0) delete timeline.default_offset;
    }
    return { ...rest, ...(tags?.length ? { tags: tags.length } : {}) };
  };
  const [one, two] = [plain(before), plain(after)];
  return [...new Set([...Object.keys(one), ...Object.keys(two)])]
    .filter((name) => !isDeepStrictEqual(one[name], two[name]))
    .sort();
}

/**
 * Up to `count` recipes that between them use the most fields, so a small copy
 * still has every kind: `[slug, record]` pairs in, slugs out.
 */
export function pickRecipes(recipes, count) {
  const left = new Map(
    recipes.map(([slug, record]) => [slug, new Set(Object.keys(record))]),
  );
  const covered = new Set();
  const picked = [];
  while (picked.length < count && left.size > 0) {
    let best;
    for (const [slug, fields] of left) {
      const adds = [...fields].filter((name) => !covered.has(name)).length;
      if (!best || adds > best.adds) best = { slug, fields, adds };
    }
    picked.push(best.slug);
    left.delete(best.slug);
    for (const name of best.fields) covered.add(name);
  }
  return picked;
}
