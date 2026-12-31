/**
 * The saves of the cooked log, a plan it follows, and the kitchen's small
 * files (shopping, leftovers, cookbooks, "two recipes"), for
 * `test/saveFiles.test.ts`. Apart from `fileSaves.ts`: they load most of the
 * editor, which each stopped save there would wait for.
 */
import {
  addBookLine,
  removeBook,
} from "../../websites/recipe-website/editor/controller/books/store";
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
import {
  addLeftover,
  eatLeftover,
} from "../../websites/recipe-website/editor/controller/curation/leftovers";
import { setApart } from "../../websites/recipe-website/editor/controller/curation/recipeTwins";
import {
  clearShopping,
  patchShopping,
} from "../../websites/recipe-website/editor/controller/curation/shopping";
import { changeShoppingUsuals } from "../../websites/recipe-website/editor/controller/curation/shoppingUsuals";
import { saveLookBack } from "../../websites/recipe-website/editor/controller/curation/lookBack";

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

export const KITCHEN_SAVES: Record<string, (dir: string) => Promise<unknown>> =
  {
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
    "leftovers put away": (contentDirectory) =>
      addLeftover(
        { contentDirectory, author },
        {
          id: "01kc000000000000000000000a",
          recipe: "pie",
          made: "2026-12-03",
          portions: 2,
          place: "fridge",
        },
      ),
    "leftovers eaten up": (contentDirectory) =>
      eatLeftover({ contentDirectory, author }, SOUP, "all"),
    "cookbook's line": (contentDirectory) =>
      addBookLine({ contentDirectory, author }, SOUP, {
        text: "Stew",
        pages: "12",
      }),
    "cookbook taken off the shelf": (contentDirectory) =>
      removeBook({ contentDirectory, author }, SOUP),
    "change of the usuals": (contentDirectory) =>
      changeShoppingUsuals(
        { contentDirectory, author },
        { add: ["eggs"], remove: ["milk"] },
      ),
    /** One line bought and one taken off, a file each. */
    "change of the shopping list": (contentDirectory) =>
      patchShopping(
        { contentDirectory, author },
        { check: [PIE], remove: [SOUP] },
      ),
    "shopping done": (contentDirectory) =>
      clearShopping({ contentDirectory, author }, { scope: "all" }),
    '"two recipes" answer': (contentDirectory) =>
      setApart({ contentDirectory, author }, ["pie", "soup"]),
  };
