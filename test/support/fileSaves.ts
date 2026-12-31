/**
 * Saves of files that are in no list, for `test/saveFiles.test.ts`, which
 * breaks each at every step it takes.
 */
import {
  removeMenu,
  writeMenu,
} from "@discontent/menus-collection/controller/write";
import { saveFiles } from "@discontent/cms/content/saveFiles";
import {
  resetGrams,
  setNutritionDefault,
} from "../../websites/recipe-website/editor/controller/curation/conversions";
import {
  addCooked,
  removeCooked,
  tickCooked,
  untickCooked,
  updateCooked,
} from "../../websites/recipe-website/editor/controller/curation/cooked";
import { applyCookedNote } from "../../websites/recipe-website/editor/controller/curation/cookedNote";
import {
  deleteGroup,
  updateGroup,
} from "../../websites/recipe-website/editor/controller/curation/groups";
import { saveLookBack } from "../../websites/recipe-website/editor/controller/curation/lookBack";
import { patchInventory } from "../../websites/recipe-website/editor/controller/curation/inventory";

const author = { name: "Ann", email: "ann@test.local" };
/** The cooked log's ids are times; these three are in the test's site. */
export const PIE = "01kc0000000000000000000001";
export const SOUP = "01kc0000000000000000000002";
export const PHOTO = "01kc0000000000000000000003.webp";
const photo = (n: number) => ({
  name: PHOTO.replace("3.webp", `${n}.webp`),
  full: Buffer.from(`photo ${n}`),
  small: Buffer.from(`small ${n}`),
});
const item = (name: string) => ({ name, href: `/${name.toLowerCase()}` });

export const FILE_SAVES: Record<string, (dir: string) => Promise<unknown>> = {
  "menu change": (contentDirectory) =>
    writeMenu(
      "header",
      { items: [item("About"), item("Talks")] },
      { contentDirectory, author },
    ),
  "first menu": (contentDirectory) =>
    writeMenu(
      "footer",
      { items: [item("Contact")] },
      { contentDirectory, author },
    ),
  "menu delete": (contentDirectory) =>
    removeMenu("header", { contentDirectory, author }),
  /** The list and the days beside it: two files that have to agree. */
  "change of what is on hand": (contentDirectory) =>
    patchInventory({ contentDirectory, author }, { remove: ["limes"] }),
  "change of the gram bank": (contentDirectory) =>
    resetGrams({ contentDirectory, author }, "walnut"),
  "change of the nutrition bank": (contentDirectory) =>
    setNutritionDefault(
      { contentDirectory, author },
      { name: "butter", option: "unsalted" },
    ),
  "Made it with a photo": (contentDirectory) =>
    addCooked(
      { contentDirectory, author },
      {
        id: "01kc0000000000000000000009",
        recipe: "pie",
        date: "2026-12-03",
        note: "Hotter",
      },
      photo(8),
    ),
  /** The new photo's two files in, the old one's out, and the entry. */
  "change of a cooking and its photo": (contentDirectory) =>
    updateCooked(
      { contentDirectory, author },
      PIE,
      { note: "Less salt" },
      photo(8),
    ),
  "cooking taken out": (contentDirectory) =>
    removeCooked({ contentDirectory, author }, PIE),
  "tick off a plan": (contentDirectory) =>
    tickCooked(
      { contentDirectory, author },
      { recipe: "pie", plan: "feast", row: "recipe:pie", date: "2026-12-01" },
    ),
  "plan started over": (contentDirectory) =>
    untickCooked({ contentDirectory, author }, { plans: ["feast"] }),
  /** The recipe's line and the note's own mark. */
  "note put into its recipe": (contentDirectory) =>
    applyCookedNote(
      { contentDirectory, author },
      {
        recipe: "pie",
        entry: PIE,
        note: "More pepper",
        changes: [
          {
            place: { part: "ingredient", index: 0 },
            was: "1 tsp pepper",
            text: "2 tsp pepper",
          },
        ],
        applied: "2026-12-02",
      },
    ),
  "look back on a plan": (contentDirectory) =>
    saveLookBack(
      { contentDirectory, author },
      {
        plan: "feast",
        at: "2026-12-04",
        dishes: [
          { row: "recipe:pie", answer: "again" },
          { row: "recipe:soup", answer: "change", note: "Thicker" },
        ],
      },
    ),
  /** Its ticks and its answers go by the new name with it. */
  "plan's rename": (contentDirectory) =>
    updateGroup({ contentDirectory, author }, "feast", { slug: "supper" }),
  "plan's delete": (contentDirectory) =>
    deleteGroup({ contentDirectory, author }, "feast"),
  /** One save over several files: each kind of change, and a new folder. */
  "save of several files": (contentDirectory) =>
    saveFiles(
      { contentDirectory, author, message: "Several files" },
      async ({ write, writeJson, remove }) => {
        await writeJson("notes/one.json", { n: 2 });
        await write("notes/deep/new/two.txt", "two");
        await remove("menus/header");
        await remove("notes/old.txt");
      },
    ),
};
