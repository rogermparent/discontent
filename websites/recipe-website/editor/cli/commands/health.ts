/**
 * `recipes health`: "Is anything broken?" — missing photos, plan rows and
 * homepage picks that point at nothing, dead links between recipes, and tags
 * with no record, in one list (`curation/health.ts`). It only reports.
 */
import type {
  HealthKind,
  HealthResult,
} from "../../controller/curation/health";
import { HEALTH_KINDS } from "../../controller/curation/health";
import { HALF_WORDS } from "recipe-website-common/util/recipeHalf";
import type { CommandDef } from "./types";

const TITLES: Record<HealthKind, string> = {
  unreadable: "Files that can't be read",
  photo: "Missing photos",
  video: "Missing videos",
  "plan-row": "Plan and collection rows",
  homepage: "Homepage picks",
  link: "Dead links",
  tag: "Tags",
};

/** Unused files listed by name; the rest are counted (`--json` has them all). */
const UNUSED_SHOWN = 10;

const count = (n: number, one: string, many = `${one}s`) =>
  `${n.toLocaleString("en-US")} ${n === 1 ? one : many}`;

function size(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 ** 2) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
}

export function formatHealth(result: HealthResult): string {
  const { scanned, problems, unused, withoutPhoto, halfRecipes } = result;
  const lines = [
    `Read ${count(scanned.recipes, "recipe")}, ${count(scanned.groups, "plan or collection", "plans and collections")}, ${count(scanned.featured, "homepage pick")} and ${count(scanned.terms, "tag")}.`,
    problems.length === 0
      ? "Nothing is broken."
      : `${count(problems.length, "thing")} to fix:`,
  ];
  for (const kind of HEALTH_KINDS) {
    const rows = problems.filter((problem) => problem.kind === kind);
    if (rows.length === 0) continue;
    lines.push("", `${TITLES[kind]} (${rows.length})`);
    for (const { name, problem, fix } of rows) {
      lines.push(`  ${name}: ${problem}`, `    ${fix}`);
    }
  }
  if (unused.length > 0 || withoutPhoto.length > 0 || halfRecipes.length > 0) {
    lines.push("", "Not broken, but worth knowing");
  }
  if (halfRecipes.length > 0) {
    lines.push(
      `  ${count(halfRecipes.length, "recipe has", "recipes have")} only half ${halfRecipes.length === 1 ? "its" : "their"} text. "Re-read the page" on the edit page looks for the rest:`,
      ...halfRecipes.flatMap(({ name, missing, source, fix }) => [
        `    ${name}: no ${HALF_WORDS[missing]}${source ? "" : ", and no source link to read"}`,
        `      ${fix}`,
      ]),
    );
  }
  if (withoutPhoto.length > 0) {
    lines.push(
      `  ${count(withoutPhoto.length, "recipe has", "recipes have")} no photo.`,
    );
  }
  if (unused.length > 0) {
    const bytes = unused.reduce((total, file) => total + file.bytes, 0);
    lines.push(
      `  ${count(unused.length, "uploaded file is", "uploaded files are")} shown nowhere (${size(bytes)}):`,
      ...unused.slice(0, UNUSED_SHOWN).map(({ path }) => `    ${path}`),
    );
    if (unused.length > UNUSED_SHOWN) {
      lines.push(
        `    and ${unused.length - UNUSED_SHOWN} more (--json lists them all)`,
      );
    }
  }
  lines.push("", "This only looked: nothing was changed.");
  return lines.join("\n");
}

export const healthCommand: CommandDef<HealthResult> = {
  name: "health",
  usage:
    "recipes health\n" +
    "  Is anything broken? Lists photos and video files that are named but missing,\n" +
    "  plan rows and homepage picks that point at nothing, links to recipes, plans,\n" +
    "  tags and uploads of this site that lead nowhere, tags with no record, and\n" +
    "  files that can't be read, each with the page to fix it on. Then recipes with\n" +
    "  no steps or no ingredients, recipes with no photo and uploads nothing shows,\n" +
    "  which break nothing. It changes nothing\n" +
    "  and visits no other site. --json: {scanned: {recipes, groups, featured,\n" +
    "  terms}, problems: [{kind, type, slug, name, problem, renamedTo?, fix}],\n" +
    "  unused: [{path, bytes}], withoutPhoto: [slug],\n" +
    "  halfRecipes: [{slug, name, missing, source?, fix}]}; kind is unreadable, photo,\n" +
    "  video, plan-row, homepage, link or tag.",
  options: {},
  async run({ backend }) {
    return backend.health();
  },
  format: formatHealth,
};

export default healthCommand;
