/**
 * 62n review fixes, in the form: "Add groups from the source" with the
 * card's groups at hand (no job, no fetch), over the real recipe form.
 *
 * - finding 2: the summary's Undo only while a list is still marked, and
 *   its message says what it undid;
 * - finding 3: Undo after a hand edit puts the moved lines back in order;
 * - finding 4: Edit as text keeps the groups past the next keystroke;
 * - finding 6: one live region; focus to the summary on start and to the
 *   section's heading when a bar goes.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { useEffect, type MutableRefObject } from "react";

import RecipeFields from "recipe-website-common/components/Form";
import { RecipeFormShell } from "recipe-website-common/components/Form/RecipeFormShell";
import {
  GroupsFormBridge,
  GroupsMarkProvider,
  restoreOrder,
} from "recipe-website-common/components/Form/groupsMark";
import { useRecipeForm } from "recipe-website-common/components/Form/formContext";
import type {
  Ingredient,
  Recipe,
} from "recipe-website-common/controller/types";
import type { SourceGroups } from "recipe-website-common/util/lineGroups";
import parseRecipeFormData from "../websites/recipe-website/editor/controller/parseFormData";

vi.mock("next/link", () => ({
  default: ({ href, children }: { href: string; children: unknown }) => (
    <a href={href}>{children as never}</a>
  ),
}));
/* The strip's server actions: never called with the groups at hand. */
vi.mock(
  "../websites/recipe-website/editor/src/app/(recipes)/new-recipe/groupsActions",
  () => ({
    groupsStartAction: vi.fn(async () => ({ message: "not in this test" })),
    groupsResultAction: vi.fn(async () => ({ message: "not in this test" })),
  }),
);

const { default: AddGroups } =
  await import("../websites/recipe-website/editor/src/app/(recipes)/new-recipe/AddGroups");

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

const CARD: SourceGroups = {
  how: "card",
  by: "WP Recipe Maker",
  ingredients: [
    {
      name: "For the crust",
      lines: ["1 1/4 cups all-purpose flour", "1/2 cup cold butter (cubed)"],
    },
    {
      name: "For the filling",
      lines: ["3 large eggs", "1/2 cup lemon juice"],
    },
  ],
  steps: [
    {
      name: "Crust",
      lines: ["Rub the butter into the flour.", "Bake the crust 15 minutes."],
    },
    {
      name: "Filling",
      lines: ["Whisk the eggs and juice.", "Pour in and bake 20 minutes."],
    },
  ],
};

const TART: Recipe = {
  name: "Lemon Tart",
  date: 1_760_400_000_000,
  ingredients: [
    { ingredient: "1 1/4 cups all-purpose flour" },
    { ingredient: "1/2 cup cold butter (cubed)" },
    { ingredient: "3 large eggs" },
    { ingredient: "1/2 cup lemon juice" },
  ],
  instructions: [
    { text: "Rub the butter into the flour." },
    { text: "Bake the crust 15 minutes." },
    { text: "Whisk the eggs and juice." },
    { text: "Pour in and bake 20 minutes." },
  ],
  source: { url: "https://example.com/tart" },
};

type FormHandle = ReturnType<typeof useRecipeForm>;

/** Hands the test the form, as a hand edit would reach it. */
function FormProbe({
  intoRef,
}: {
  intoRef: MutableRefObject<FormHandle | null>;
}) {
  const form = useRecipeForm();
  useEffect(() => {
    intoRef.current = form;
  }, [form, intoRef]);
  return null;
}

async function renderForm(recipe: Recipe) {
  const formRef: MutableRefObject<FormHandle | null> = { current: null };
  const view = render(
    <GroupsMarkProvider>
      <AddGroups sourceUrl="https://example.com/tart" atHand={CARD} />
      <RecipeFormShell action={() => {}} recipe={recipe} slug="lemon-tart">
        <GroupsFormBridge />
        <FormProbe intoRef={formRef} />
        <RecipeFields recipe={recipe} slug="lemon-tart" />
      </RecipeFormShell>
    </GroupsMarkProvider>,
  );
  /* Let the Lexical fields mount and mirror their values. */
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 50));
  });
  return { ...view, formRef };
}

function posted(container: HTMLElement) {
  const form = container.querySelector("form#recipe-form") as HTMLFormElement;
  const parsed = parseRecipeFormData(new FormData(form));
  expect(parsed.success).toBe(true);
  return parsed.data!;
}

const texts = (lines: readonly Ingredient[] | undefined) =>
  (lines ?? []).map((line) =>
    line.type === "heading" ? `# ${line.ingredient}` : line.ingredient,
  );

async function addGroups() {
  await act(async () => {
    fireEvent.click(
      screen.getByRole("button", { name: "Add groups from the source" }),
    );
  });
}

/* The whole form mounts in each test: the first, cold, can pass 5 s under
 * a loaded run. */
describe(
  "Add groups from the source, in the form (62n review)",
  {
    timeout: 30_000,
  },
  () => {
    it("offers the summary's Undo only while a list is marked, and says what it undid (finding 2)", async () => {
      const { container } = await renderForm(TART);
      await addGroups();
      const summary = screen.getByTestId("add-groups-summary");
      expect(
        within(summary).getByRole("button", {
          name: "Undo the ingredient and step groups added",
        }),
      ).toBeTruthy();

      /* Keep the ingredients: the summary's Undo is the steps' alone. */
      await act(async () => {
        fireEvent.click(
          screen.getByRole("button", { name: "Keep the ingredients groups" }),
        );
      });
      expect(screen.getByTestId("add-groups-marked").textContent).toContain(
        "Marked in Steps",
      );
      await act(async () => {
        fireEvent.click(
          within(summary).getByRole("button", {
            name: "Undo the step groups added",
          }),
        );
      });
      expect(screen.getByTestId("add-groups-message").textContent).toBe(
        "Undone: the step groups are out again. The ingredient groups you kept stay.",
      );
      const data = posted(container);
      expect(texts(data.ingredients)).toEqual([
        "# For the crust:",
        TART.ingredients![0].ingredient,
        TART.ingredients![1].ingredient,
        "# For the filling:",
        TART.ingredients![2].ingredient,
        TART.ingredients![3].ingredient,
      ]);
      expect(
        (data.instructions ?? []).every((entry) => !("instructions" in entry)),
      ).toBe(true);
    });

    it("has no Undo once both lists are kept, and says so (finding 2)", async () => {
      const { container } = await renderForm(TART);
      await addGroups();
      await act(async () => {
        fireEvent.click(
          screen.getByRole("button", { name: "Keep the ingredients groups" }),
        );
      });
      await act(async () => {
        fireEvent.click(
          screen.getByRole("button", { name: "Keep the steps groups" }),
        );
      });
      const summary = screen.getByTestId("add-groups-summary");
      expect(within(summary).queryByRole("button")).toBeNull();
      expect(screen.getByTestId("add-groups-marked").textContent).toBe(
        "Kept: the ingredient and step groups. Save writes what you kept.",
      );
      expect(texts(posted(container).ingredients)[0]).toBe("# For the crust:");
    });

    it("puts lines a grouping moved back in order on Undo after a hand edit (finding 3)", async () => {
      /* The recipe's order differs from the page's: the lines move. */
      const shuffled: Recipe = {
        ...TART,
        ingredients: [
          { ingredient: "3 large eggs" },
          { ingredient: "1 1/4 cups all-purpose flour" },
          { ingredient: "1/2 cup lemon juice" },
          { ingredient: "1/2 cup cold butter (cubed)" },
        ],
      };
      const { container, formRef } = await renderForm(shuffled);
      await addGroups();
      expect(texts(posted(container).ingredients)).toEqual([
        "# For the crust:",
        "1 1/4 cups all-purpose flour",
        "1/2 cup cold butter (cubed)",
        "# For the filling:",
        "3 large eggs",
        "1/2 cup lemon juice",
      ]);
      /* A hand edit of another list: the ingredients stay as grouped. */
      await act(async () => {
        formRef.current!.setFieldValue("name", "Lemon Tart, edited");
      });
      /* And one of the ingredients: the bar goes (the list is the person's). */
      await act(async () => {
        formRef.current!.setFieldValue("ingredients", (lines: Ingredient[]) => [
          ...lines,
          { ingredient: "a pinch of salt" },
        ]);
      });
      expect(screen.queryByTestId("groups-mark-ingredients")).toBeNull();
      await act(async () => {
        fireEvent.click(
          within(screen.getByTestId("add-groups-summary")).getByRole("button", {
            name: "Undo the ingredient and step groups added",
          }),
        );
      });
      expect(texts(posted(container).ingredients)).toEqual([
        "3 large eggs",
        "1 1/4 cups all-purpose flour",
        "1/2 cup lemon juice",
        "1/2 cup cold butter (cubed)",
        "a pinch of salt",
      ]);
      expect(screen.getByTestId("add-groups-message").textContent).toContain(
        "Undone: the ingredient and step groups are out again.",
      );
    });

    it("keeps the groups in Edit as text past the next keystroke (finding 4)", async () => {
      const { container } = await renderForm(TART);
      await act(async () => {
        fireEvent.click(screen.getByRole("button", { name: "Edit as text" }));
      });
      await addGroups();
      const area = container.querySelector(
        "#ingredients-paste-area",
      ) as HTMLTextAreaElement;
      expect(area.value).toContain("For the crust:");
      await act(async () => {
        fireEvent.change(area, { target: { value: `${area.value}\nsalt` } });
      });
      const after = texts(posted(container).ingredients);
      expect(after[0]).toBe("# For the crust:");
      expect(after).toContain("# For the filling:");
      expect(after[after.length - 1]).toBe("salt");

      /* Typed since, so the bar is gone; the summary's Undo, in text mode:
       * the headings come out and the text follows the list back. */
      expect(screen.queryByTestId("groups-mark-ingredients")).toBeNull();
      await act(async () => {
        fireEvent.click(
          within(screen.getByTestId("add-groups-summary")).getByRole("button", {
            name: "Undo the ingredient and step groups added",
          }),
        );
      });
      const now = container.querySelector(
        "#ingredients-paste-area",
      ) as HTMLTextAreaElement;
      expect(now.value).not.toContain("For the crust:");
      expect(now.value).toContain("salt");
      expect(texts(posted(container).ingredients)).toEqual([
        ...TART.ingredients!.map((line) => line.ingredient),
        "salt",
      ]);
    });

    it("has one live region, and moves focus where the controls went (finding 6)", async () => {
      await renderForm(TART);
      const strip = screen.getByTestId("add-groups");
      await addGroups();
      expect(within(strip).getAllByRole("status")).toHaveLength(1);
      const bar = screen.getByRole("group", {
        name: "Groups added to the ingredients",
      });
      expect(within(bar).queryAllByRole("status")).toHaveLength(0);
      expect(
        screen.getByTestId("add-groups-summary").getAttribute("role"),
      ).toBeNull();
      /* The button went: focus is on the summary. */
      expect(document.activeElement).toBe(
        screen.getByTestId("add-groups-summary"),
      );
      /* A bar's Keep takes the bar away: focus to its section's heading. */
      await act(async () => {
        fireEvent.click(
          screen.getByRole("button", { name: "Keep the steps groups" }),
        );
      });
      expect(document.activeElement?.tagName).toBe("H2");
      expect(document.activeElement?.textContent).toBe("Steps");
    });
  },
);

describe("restoreOrder (62n review 3)", () => {
  it("puts found lines back in their order and leaves the rest in place", () => {
    const a = { text: "a" };
    const b = { text: "b" };
    const c = { text: "c" };
    const edited = { text: "b, edited" };
    expect(restoreOrder([c, a, b], [a, b, c])).toEqual({
      list: [a, b, c],
      whole: true,
    });
    const back = restoreOrder([c, edited, a], [a, b, c]);
    expect(back.list).toEqual([a, edited, c]);
    expect(back.whole).toBe(false);
    /* An equal copy is found when the object itself is not. */
    expect(restoreOrder([{ text: "c" }, a], [a, c]).list).toEqual([
      a,
      { text: "c" },
    ]);
  });
});
