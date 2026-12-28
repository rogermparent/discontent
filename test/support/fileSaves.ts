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
import { patchInventory } from "../../websites/recipe-website/editor/controller/curation/inventory";

const author = { name: "Ann", email: "ann@test.local" };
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
