// The edit pages after a refused save: what changed since the form was opened,
// a choice for what both changed, and the form filled again over the newer
// version. The real forms, with the save itself answered by the test.

import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

import { BASE_VERSION_FIELD } from "@discontent/cms/forms/formState";
import type { RecipeFormState } from "recipe-website-common/controller/formState";
import type { Group, Recipe } from "recipe-website-common/controller/types";

import EditGroupForm from "../websites/recipe-website/editor/src/app/(recipes)/group/[slug]/edit/form";
import EditRecipeForm from "../websites/recipe-website/editor/src/app/(recipes)/recipe/[slug]/edit/form";

const actions = vi.hoisted(() => ({
  saveRecipe: vi.fn(),
  updateGroup: vi.fn(),
}));
vi.mock("../websites/recipe-website/editor/controller/actions", () => ({
  saveRecipe: actions.saveRecipe,
}));
vi.mock("../websites/recipe-website/editor/controller/actions/groups", () => ({
  updateGroup: actions.updateGroup,
}));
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
  actions.saveRecipe.mockReset();
  actions.updateGroup.mockReset();
});

const settle = () =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 50));
  });

/** The item's own name: an ingredient's and a step's are labelled "Name" too. */
const nameInput = () =>
  document.querySelector<HTMLInputElement>('input[name="name"]')!;

const SOUP: Recipe = {
  name: "Bean Soup",
  date: 1_760_400_000_000,
  description: "Thick.",
  prepTime: 10,
  cookTime: 30,
  ingredients: [{ ingredient: "beans" }, { ingredient: "stock" }],
  instructions: [{ text: "Simmer." }],
};

/** What the action was sent, call by call. */
function sent(mock: typeof actions.saveRecipe, call: number): FormData {
  return mock.mock.calls[call]!.at(-1) as FormData;
}

/** A refusal as the server words it, with what it was sent. */
function refusal(newer: Recipe, version: string) {
  return async (
    _date: number,
    slug: string,
    _state: unknown,
    form: FormData,
  ): Promise<RecipeFormState> => ({
    message: "This recipe changed since you opened it. Nothing was saved.",
    changed: { slug, version, record: newer },
    formData: {
      ...SOUP,
      slug: String(form.get("slug") ?? slug),
      name: String(form.get("name")),
      cookTime: Number(form.get("cookTime")),
    } as RecipeFormState["formData"],
  });
}

describe("the recipe's edit page after a refused save", () => {
  it("shows what changed, joins both changes into the form, and saves over the newer version", async () => {
    const newer: Recipe = { ...SOUP, description: "Thick and smoky." };
    actions.saveRecipe
      .mockImplementationOnce(refusal(newer, "v2"))
      .mockResolvedValue({ message: "", errors: {} });
    render(<EditRecipeForm recipe={SOUP} slug="bean-soup" version="v1" />);
    await settle();
    fireEvent.change(nameInput(), {
      target: { value: "Smoky Bean Soup" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));

    const panel = await screen.findByTestId("changed-since-opened");
    expect(sent(actions.saveRecipe, 0).get(BASE_VERSION_FIELD)).toBe("v1");
    expect(within(panel).getByTestId("merge-description")).toHaveTextContent(
      "Thick and smoky.",
    );
    expect(within(panel).getByTestId("merge-mine-only")).toHaveTextContent(
      "name",
    );
    /* What was typed is still there. */
    expect(nameInput()).toHaveValue("Smoky Bean Soup");

    fireEvent.click(
      within(panel).getByRole("button", { name: "Keep both changes" }),
    );
    await settle();
    expect(screen.queryByTestId("changed-since-opened")).toBeNull();
    expect(screen.getByTestId("recipe-form-merged")).toHaveTextContent(
      "Both changes are in the form.",
    );
    /* Nothing was written by the merge itself. */
    expect(actions.saveRecipe).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(actions.saveRecipe).toHaveBeenCalledTimes(2));
    const second = sent(actions.saveRecipe, 1);
    expect(second.get(BASE_VERSION_FIELD)).toBe("v2");
    expect(second.get("name")).toBe("Smoky Bean Soup");
    expect(second.get("description")).toBe("Thick and smoky.");
  });

  it("asks which to keep for a field both changed", async () => {
    const newer: Recipe = { ...SOUP, name: "White Bean Soup" };
    actions.saveRecipe.mockImplementation(refusal(newer, "v2"));
    render(<EditRecipeForm recipe={SOUP} slug="bean-soup" version="v1" />);
    await settle();
    fireEvent.change(nameInput(), {
      target: { value: "Smoky Bean Soup" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));

    const panel = await screen.findByTestId("changed-since-opened");
    const both = within(panel).getByRole("button", {
      name: "Keep both changes",
    });
    expect(both).toBeDisabled();
    fireEvent.click(within(panel).getByLabelText("The newer version"));
    expect(both).toBeEnabled();
    fireEvent.click(both);
    await settle();
    expect(nameInput()).toHaveValue("White Bean Soup");
  });

  it("offers a deleted recipe back as a new one", async () => {
    actions.saveRecipe.mockImplementation(async () => ({
      message: "This recipe was deleted since you opened it.",
      gone: true,
      formData: { ...SOUP, slug: "bean-soup" },
    }));
    render(<EditRecipeForm recipe={SOUP} slug="bean-soup" version="v1" />);
    await settle();
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    fireEvent.click(
      await screen.findByRole("button", { name: "Save as a new recipe" }),
    );
    await waitFor(() => expect(actions.saveRecipe).toHaveBeenCalledTimes(2));
    expect(sent(actions.saveRecipe, 1).get("saveAs")).toBe("new");
  });
});

describe("a plan's edit page after a refused save", () => {
  it("joins a dish added elsewhere with the name typed here", async () => {
    const plan: Group = {
      name: "This week",
      date: 1_760_400_000_000,
      kind: "meal-plan",
      items: [{ recipe: "bean-soup" }],
    };
    const newer: Group = {
      ...plan,
      items: [{ recipe: "bean-soup" }, { recipe: "pie" }],
    };
    actions.updateGroup.mockImplementationOnce(
      async (_date: number, slug: string, _state: unknown, form: FormData) => ({
        message: "This plan changed since you opened it. Nothing was saved.",
        changed: { slug, version: "v2", record: newer },
        formData: { ...plan, slug, name: String(form.get("name")) },
      }),
    );
    actions.updateGroup.mockResolvedValue({ message: "", errors: {} });
    render(<EditGroupForm group={plan} slug="this-week" version="v1" />);
    await settle();
    fireEvent.change(nameInput(), {
      target: { value: "Next week" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Submit" }));

    const panel = await screen.findByTestId("changed-since-opened");
    expect(panel).toHaveTextContent("This plan changed since you opened it");
    fireEvent.click(
      within(panel).getByRole("button", { name: "Keep both changes" }),
    );
    await settle();
    expect(nameInput()).toHaveValue("Next week");
    fireEvent.click(screen.getByRole("button", { name: "Submit" }));
    await waitFor(() => expect(actions.updateGroup).toHaveBeenCalledTimes(2));
    const second = sent(actions.updateGroup, 1);
    expect(second.get(BASE_VERSION_FIELD)).toBe("v2");
    expect([...second.values()].map(String).join("\n")).toContain("pie");
  });
});
