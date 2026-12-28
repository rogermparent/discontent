/**
 * "Re-read the page" on the edit page's strip (`FillFromSource`): the job is
 * asked to compare, the differences are shown and nothing is put in the form
 * until it is taken; "Put mine back" undoes it, and never over a later edit.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import {
  editValuesOfRecipe,
  type EditValues,
} from "recipe-website-common/util/editRequest";
import type { Recipe } from "recipe-website-common/controller/types";

const start = vi.fn();
const result = vi.fn();
vi.mock(
  "../websites/recipe-website/editor/src/app/(recipes)/recipe/[slug]/edit/fillActions",
  () => ({ fillStartAction: start, fillResultAction: result }),
);
vi.mock(
  "../websites/recipe-website/editor/src/app/(recipes)/new-recipe/ImportProgress",
  () => ({ default: () => null }),
);
const { default: FillFromSource } =
  await import("../websites/recipe-website/editor/src/app/(recipes)/recipe/[slug]/edit/FillFromSource");

const STORED = {
  name: "Toffee Squares",
  date: 1,
  description: "Nan's favourite.",
  ingredients: [{ ingredient: "200g flour" }],
  instructions: [{ text: "Melt it all." }],
  source: { url: "https://bakes.example/toffee" },
} as Recipe;

const READ = {
  slug: "toffee-squares",
  url: "https://bakes.example/toffee",
  reread: true,
  source: {
    description: "Nan's favourite.",
    ingredients: [
      { ingredient: "200g flour" },
      { ingredient: "1 tin caramel" },
    ],
    instructions: [{ text: "Rub it in." }, { text: "Bake it." }],
  },
  filled: [],
  patch: {},
};

/** The strip over a form of one object. */
function strip(llmModel?: string) {
  const form = { values: editValuesOfRecipe(STORED) as EditValues };
  const onTake = vi.fn((field: string, value: unknown) => {
    form.values = { ...form.values, [field]: value };
  });
  render(
    <FillFromSource
      slug="toffee-squares"
      sourceUrl="https://bakes.example/toffee"
      stored={STORED}
      llmModel={llmModel}
      onApply={() => ({ nothing: true })}
      onUndo={() => undefined}
      readValues={() => form.values}
      onTake={onTake}
    />,
  );
  return { form, onTake };
}

async function press(name: string | RegExp) {
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name }));
  });
}

beforeEach(() => {
  start.mockReset().mockResolvedValue({ job: "J1", stored: false });
  result.mockReset().mockResolvedValue({ result: READ });
});

describe("Re-read the page", () => {
  it("shows what differs, and takes only what is picked", async () => {
    const { form, onTake } = strip();
    await press("Re-read the page");
    expect(start).toHaveBeenCalledWith("toffee-squares", { reread: true });
    const list = await screen.findByTestId("source-differences");
    expect(onTake).not.toHaveBeenCalled();
    expect(within(list).queryByTestId("source-field-description")).toBeNull();
    const lines = within(list).getByTestId("source-field-ingredients");
    expect(lines.textContent).toContain("The page has 1 more.");
    expect(lines.textContent).toContain("1 tin caramel");

    await press("Use the steps from the page");
    expect(form.values.instructions).toEqual(READ.source.instructions);
    expect(form.values.ingredients).toEqual(STORED.ingredients);
    await press("Put my steps back");
    expect(form.values.instructions).toEqual(STORED.instructions);
    expect(list.textContent).toContain("Your steps went back in the form.");
  });

  it("keeps an edit made since", async () => {
    const { form } = strip();
    await press("Re-read the page");
    await screen.findByTestId("source-differences");
    await press("Use the steps from the page");
    form.values = { ...form.values, instructions: [{ text: "Mine now." }] };
    await press("Put my steps back");
    expect(form.values.instructions).toEqual([{ text: "Mine now." }]);
    expect(screen.getByTestId("source-differences").textContent).toContain(
      "You edited the steps since, so your edit was kept.",
    );
  });

  it("offers the model for a page code read, and shows no differences after a plain fill", async () => {
    strip("qwen3:8b");
    await press("Re-read the page");
    await screen.findByTestId("source-differences");
    await press("Read it again with AI");
    expect(start).toHaveBeenLastCalledWith("toffee-squares", {
      reread: true,
      force: true,
    });

    result.mockResolvedValue({ result: { ...READ, reread: undefined } });
    await press("Fill gaps from the source");
    await screen.findByText(/^Nothing new from the source/);
    expect(screen.queryByTestId("source-differences")).toBeNull();
    expect(screen.queryByRole("button", { name: /with AI/ })).toBeNull();
  });
});
