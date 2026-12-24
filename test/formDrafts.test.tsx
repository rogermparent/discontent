// The forms with their drafts (70d): what was typed is there when the form is
// opened again, over the item as it is now, with every mark that holds Save.
// The keeper itself is `draftKeeper.test.ts`'s. The real forms, with the save
// answered by the test.

import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import type { ReactElement } from "react";
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

import { BASE_VERSION_FIELD } from "@discontent/cms/forms/formState";
import readFormFields from "@discontent/cms/forms/readFormFields";
import type { Group, Recipe } from "recipe-website-common/controller/types";
import { recipeToFormValues } from "recipe-website-common/components/Form/formContext";
import {
  marksStillHeld,
  type RecipeDraft,
} from "recipe-website-common/components/Form/recipeDraft";
import { appState } from "recipe-website-common/state/appState";
import { draft } from "recipe-website-common/state/kinds";

import NewRecipeForm from "../websites/recipe-website/editor/src/app/(recipes)/new-recipe/form";
import EditGroupForm from "../websites/recipe-website/editor/src/app/(recipes)/group/[slug]/edit/form";
import EditRecipeForm from "../websites/recipe-website/editor/src/app/(recipes)/recipe/[slug]/edit/form";
import NewTermForm from "../websites/recipe-website/editor/src/app/(recipes)/tags/new/form";

const actions = vi.hoisted(() => ({
  saveRecipe: vi.fn(),
  createRecipe: vi.fn(),
  updateGroup: vi.fn(),
  createTermFromForm: vi.fn(),
}));
vi.mock("../websites/recipe-website/editor/controller/actions", () => ({
  saveRecipe: actions.saveRecipe,
  createRecipe: actions.createRecipe,
  overwriteRecipe: vi.fn(),
}));
vi.mock("../websites/recipe-website/editor/controller/actions/groups", () => ({
  updateGroup: actions.updateGroup,
}));
vi.mock(
  "../websites/recipe-website/editor/controller/actions/tagTerms",
  () => ({ createTermFromForm: actions.createTermFromForm }),
);
vi.mock(
  "../websites/recipe-website/editor/src/app/(recipes)/recipe/[slug]/edit/choicesActions",
  () => ({ choicesStartAction: vi.fn(), choicesResultAction: vi.fn() }),
);
vi.mock(
  "../websites/recipe-website/editor/src/app/(recipes)/recipe/[slug]/edit/gramsActions",
  () => ({
    gramsStartAction: vi.fn(),
    gramsResultAction: vi.fn(),
    saveGramsToBankAction: vi.fn(),
  }),
);
vi.mock(
  "../websites/recipe-website/editor/src/app/(recipes)/recipe/[slug]/edit/nutritionActions",
  () => ({
    nutritionPreviewAction: vi.fn(),
    nutritionStartAction: vi.fn(),
    nutritionResultAction: vi.fn(),
    saveNutritionToBankAction: vi.fn(),
  }),
);
vi.mock(
  "../websites/recipe-website/editor/src/app/(recipes)/recipe/[slug]/edit/editActions",
  () => ({ editStartAction: vi.fn(), editResultAction: vi.fn() }),
);
vi.mock(
  "../websites/recipe-website/editor/src/app/(recipes)/recipe/[slug]/edit/fillActions",
  () => ({ fillStartAction: vi.fn(), fillResultAction: vi.fn() }),
);
vi.mock(
  "../websites/recipe-website/editor/src/app/(recipes)/new-recipe/groupsActions",
  () => ({ groupsStartAction: vi.fn(), groupsResultAction: vi.fn() }),
);
vi.mock(
  "../websites/recipe-website/editor/src/app/(recipes)/new-recipe/readyActions",
  () => ({ readyStartAction: vi.fn(), readyResultAction: vi.fn() }),
);
vi.mock(
  "../websites/recipe-website/editor/src/app/(recipes)/new-recipe/actions",
  () => ({
    importRecipeAction: vi.fn(),
    importRecipeTextAction: vi.fn(),
    importRecipePhotoAction: vi.fn(),
  }),
);
vi.mock(
  "../websites/recipe-website/editor/src/app/(recipes)/new-recipe/batchActions",
  () => ({ importRecipeBatchAction: vi.fn() }),
);
vi.mock(
  "../websites/recipe-website/editor/src/app/(recipes)/new-recipe/duplicateActions",
  () => ({
    copySlugAction: vi.fn(),
    sameSourceAction: vi.fn(),
  }),
);
vi.mock(
  "../websites/recipe-website/editor/src/app/(recipes)/new-recipe/linkedActions",
  () => ({ renameLinkedAction: vi.fn() }),
);
vi.mock(
  "../websites/recipe-website/editor/src/app/(recipes)/new-recipe/roundupActions",
  () => ({}),
);
vi.mock("next/link", () => ({
  default: ({ href, children }: { href: string; children: unknown }) => (
    <a href={href}>{children as never}</a>
  ),
}));

beforeAll(() => {
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
});
afterAll(() => {
  vi.unstubAllGlobals();
});
beforeEach(() => {
  Object.values(actions).forEach((action) => action.mockReset());
  localStorage.clear();
  sessionStorage.clear();
  appState().belongTo("roger");
});
afterEach(cleanup);

const settle = () =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 50));
  });

/** The page opened: a form of its own each time, the last one left. */
async function visit(page: ReactElement) {
  cleanup();
  render(page);
  await settle();
}

const field = (name: string) =>
  document.querySelector<HTMLInputElement>(`[name="${name}"]`)!;
const type = (name: string, value: string) =>
  fireEvent.change(field(name), { target: { value } });
const bar = () => screen.findByTestId("draft-bar");

const SOUP: Recipe = {
  name: "Bean Soup",
  date: 1_760_400_000_000,
  description: "Thick.",
  prepTime: 10,
  cookTime: 30,
  ingredients: [{ ingredient: "1 cup beans" }, { ingredient: "stock" }],
  instructions: [{ text: "Simmer." }],
};

describe("a recipe's edit page", () => {
  const open = (recipe = SOUP, version = "v1") =>
    visit(
      <EditRecipeForm recipe={recipe} slug="bean-soup" version={version} />,
    );

  it("has what was typed when it is opened again, until it is discarded", async () => {
    await open();
    expect(screen.queryByTestId("draft-bar")).toBeNull();
    type("name", "Smoky Bean Soup");
    await open();
    expect(field("name")).toHaveValue("Smoky Bean Soup");
    expect(await bar()).toHaveTextContent(/^Restored unsaved changes from/);
    expect(screen.getByTestId("recipe-form-changes")).toHaveTextContent(
      "1 change",
    );

    fireEvent.click(screen.getByRole("button", { name: "Discard" }));
    await settle();
    expect(field("name")).toHaveValue("Bean Soup");
    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    await settle();
    expect(field("name")).toHaveValue("Smoky Bean Soup");
    fireEvent.click(screen.getByRole("button", { name: "Discard" }));
    await settle();
    await open();
    expect(field("name")).toHaveValue("Bean Soup");
    expect(screen.queryByTestId("draft-bar")).toBeNull();
  });

  it("joins a draft with a recipe that has changed since, on request", async () => {
    await open();
    type("name", "Smoky Bean Soup");
    await open({ ...SOUP, description: "Thick and smoky." }, "v2");
    const panel = await screen.findByTestId("changed-since-opened");
    expect(panel).toHaveTextContent(
      /This recipe changed since your unsaved changes from/,
    );
    expect(within(panel).getByTestId("merge-description")).toHaveTextContent(
      "Thick and smoky.",
    );
    expect(field("name")).toHaveValue("Smoky Bean Soup");
    /* Saved as it is, it would be refused. */
    expect(field(BASE_VERSION_FIELD)).toHaveValue("v1");

    fireEvent.click(
      within(panel).getByRole("button", { name: "Keep both changes" }),
    );
    await settle();
    expect(field(BASE_VERSION_FIELD)).toHaveValue("v2");
    expect(field("name")).toHaveValue("Smoky Bean Soup");
    expect(field("description")).toHaveValue("Thick and smoky.");

    /* Left there, it is over the newer version now. */
    type("recipeYield", "4 bowls");
    await open({ ...SOUP, description: "Thick and smoky." }, "v2");
    expect(screen.queryByTestId("changed-since-opened")).toBeNull();
    expect(field("name")).toHaveValue("Smoky Bean Soup");
  });

  it("discarding an older draft shows the recipe as it is now", async () => {
    await open();
    type("name", "Smoky Bean Soup");
    await open({ ...SOUP, name: "White Bean Soup" }, "v2");
    await screen.findByTestId("changed-since-opened");
    fireEvent.click(screen.getByRole("button", { name: "Discard" }));
    await settle();
    expect(screen.queryByTestId("changed-since-opened")).toBeNull();
    expect(field("name")).toHaveValue("White Bean Soup");
    expect(field(BASE_VERSION_FIELD)).toHaveValue("v2");
  });

  it("still holds Save for a change of the model's that nobody has looked at", async () => {
    const after = "1 cup (180 g) beans";
    const held: RecipeDraft = {
      recipe: { ...SOUP, ingredients: [{ ingredient: after }] },
      slug: "bean-soup",
      base: { recipe: SOUP, slug: "bean-soup" },
      parts: {
        grams: [
          {
            id: "gram-1",
            at: 0,
            source: "model",
            before: "1 cup beans",
            after,
            grams: 180,
            why: "a cup of dried beans",
          },
        ],
      },
    };
    appState().set(draft, "recipe/bean-soup~1", {
      at: Date.now(),
      by: "",
      title: "Bean Soup",
      over: "v1",
      files: [],
      held,
    });
    await open();
    expect(await screen.findByTestId("recipe-form-held")).toHaveTextContent(
      "Keep or undo the 1 marked gram line",
    );
    expect(screen.getByRole("button", { name: "Save" })).toBeDisabled();
  });

  it("keeps an edit's mark, and drops it from a field changed by hand since", () => {
    const left = recipeToFormValues(
      { ...SOUP, description: "Thicker.", prepTime: 20 },
      "bean-soup",
    );
    const marks = {
      filled: ["description" as const, "image" as const],
      estimated: ["prepTime" as const],
      edited: {
        requests: [{ request: "tidy", model: "a model" }],
        fields: ["name" as const, "description" as const],
        accepted: [],
        before: { name: "Soup", description: "Thick." },
        after: { name: SOUP.name, description: "Thicker." },
      },
    };
    const values = { ...left, description: "Mine.", prepTime: 20 };
    expect(marksStillHeld(marks, left, values)).toMatchObject({
      filled: ["image"],
      estimated: ["prepTime"],
      edited: {
        fields: ["name"],
        before: { name: "Soup" },
        after: { name: SOUP.name },
      },
    });
  });
});

describe("a plan's edit page", () => {
  const plan: Group = {
    name: "This week",
    date: 1_760_400_000_000,
    kind: "meal-plan",
    items: [{ recipe: "bean-soup", label: "Mon", day: 1, meal: "dinner" }],
  };
  const open = (group = plan, version = "v1") =>
    visit(<EditGroupForm group={group} slug="this-week" version={version} />);

  it("keeps half-typed rows, which a save would drop or refuse", async () => {
    await open();
    fireEvent.click(screen.getByRole("button", { name: "Add recipe" }));
    type("items[1].label", "Tue");
    type("items[1].scale", "two");
    await open();
    expect(await bar()).toHaveTextContent("Restored unsaved changes");
    expect(field("items[0].recipe")).toHaveValue("bean-soup");
    expect(field("items[0].day")).toHaveValue("1");
    expect(field("items[1].recipe")).toHaveValue("");
    expect(field("items[1].label")).toHaveValue("Tue");
    expect(field("items[1].scale")).toHaveValue("two");
  });

  it("joins a draft with a dish added since", async () => {
    await open();
    type("name", "Next week");
    await open(
      { ...plan, items: [...plan.items, { recipe: "pie", label: "Tue" }] },
      "v2",
    );
    const panel = await screen.findByTestId("changed-since-opened");
    expect(panel).toHaveTextContent(
      /This plan changed since your unsaved changes from/,
    );
    fireEvent.click(
      within(panel).getByRole("button", { name: "Keep both changes" }),
    );
    await settle();
    expect(field("name")).toHaveValue("Next week");
    expect(field("items[1].recipe")).toHaveValue("pie");
    expect(field(BASE_VERSION_FIELD)).toHaveValue("v2");
  });

  it("a save it can't read leaves what was typed", async () => {
    actions.updateGroup.mockResolvedValue({
      message: "Error parsing group",
      errors: { items: ["A scale is a number."] },
    });
    await open();
    type("name", "Next week");
    type("items[0].scale", "two");
    fireEvent.click(screen.getByRole("button", { name: "Submit" }));
    await screen.findByText("Error parsing group");
    await settle();
    expect(field("name")).toHaveValue("Next week");
    expect(field("items[0].scale")).toHaveValue("two");
  });
});

describe("a new recipe", () => {
  const open = (address: string, importUrl?: string) => {
    history.replaceState(null, "", address);
    return visit(
      <NewRecipeForm
        initialState={null}
        initialImportUrl={importUrl}
        terms={[]}
      />,
    );
  };

  it("comes back, and one an import opens starts empty beside it", async () => {
    await open("/new-recipe");
    type("name", "Leek Pie");
    await open("/new-recipe?import=x", "https://site.example/dal");
    expect(field("name")).toHaveValue("");
    expect(await bar()).toHaveTextContent(/^Also unsaved: Leek Pie/);
    await open("/new-recipe");
    expect(field("name")).toHaveValue("Leek Pie");
    fireEvent.click(screen.getByRole("button", { name: "Start a new one" }));
    await settle();
    expect(field("name")).toHaveValue("");
    fireEvent.click(screen.getByRole("button", { name: "Open Leek Pie" }));
    await settle();
    expect(field("name")).toHaveValue("Leek Pie");
  });

  it("keeps a link typed in Start from", async () => {
    await open("/new-recipe");
    type("importMode", "https://site.example/dal");
    await open("/new-recipe");
    expect(field("importMode")).toHaveValue("https://site.example/dal");
  });
});

describe("a new term", () => {
  const open = (parent?: string) => {
    /* Which draft a page had is remembered by its address. */
    history.replaceState(null, "", parent ? `/?parent=${parent}` : "/");
    return visit(<NewTermForm parentOptions={[]} parent={parent} />);
  };

  it("comes back, after a refusal too, and a link with a parent starts empty", async () => {
    actions.createTermFromForm.mockResolvedValue({
      message: "The term was not saved.",
      errors: { slug: ["Taken."] },
    });
    await open();
    type("label", "Fish stews");
    fireEvent.click(screen.getByRole("button", { name: "Submit" }));
    await screen.findByText("The term was not saved.");
    await waitFor(() => expect(field("label")).toHaveValue("Fish stews"));
    await open();
    expect(field("label")).toHaveValue("Fish stews");

    await open("soups");
    expect(field("label")).toHaveValue("");
    expect(await bar()).toHaveTextContent(/^Also unsaved: Fish stews/);
    fireEvent.click(screen.getByRole("button", { name: "Open Fish stews" }));
    await settle();
    expect(field("label")).toHaveValue("Fish stews");
  });
});

it("a form left for another at once keeps its draft under its own address", async () => {
  history.replaceState(null, "", "/tags/new");
  await visit(<NewTermForm parentOptions={[]} />);
  type("label", "Fish stews");
  /* The address changes before the form goes: the app's switch of tabs. */
  history.replaceState(null, "", "/tags/new?parent=soups");
  await visit(<NewTermForm parentOptions={[]} parent="soups" />);
  expect(field("label")).toHaveValue("");
  expect(await bar()).toHaveTextContent(/^Also unsaved: Fish stews/);
});

it("a form's text never includes a password, nor a file", () => {
  render(
    <form data-testid="form">
      <input name="name" defaultValue="Pie" />
      <input name="tags[0]" defaultValue="soup" />
      <input name="secret" type="password" defaultValue="hunter2" />
      <input name={BASE_VERSION_FIELD} type="hidden" defaultValue="v1" />
      <input name="image" type="file" />
    </form>,
  );
  expect(readFormFields(screen.getByTestId<HTMLFormElement>("form"))).toEqual({
    fields: { name: "Pie", tags: ["soup"] },
    files: [],
  });
});
