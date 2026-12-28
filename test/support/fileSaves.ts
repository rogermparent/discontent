/**
 * Saves of files that are in no list, for `test/saveFiles.test.ts`, which
 * breaks each at every step it takes.
 */
import {
  removeMenu,
  writeMenu,
} from "@discontent/menus-collection/controller/write";
import { saveFiles } from "@discontent/cms/content/saveFiles";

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
