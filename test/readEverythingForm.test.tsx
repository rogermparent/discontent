/**
 * "Read everything" in the browser (`docs/read-everything.md`): one press
 * reads, one review opens with every part ticked, one press takes them all
 * and saves; a part left out stays out; typing isn't interrupted; a failed
 * nutrition write keeps the review open.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { recipeToFormValues } from "recipe-website-common/components/Form/formContext";
import type { ReadAllResult } from "../websites/recipe-website/editor/controller/readAll";
import type { ReadableForm } from "../websites/recipe-website/editor/src/app/(recipes)/new-recipe/ReadEverything";

const actions = vi.hoisted(() => ({
  readAllStartAction: vi.fn(),
  readAllResultAction: vi.fn(),
  keepNutritionAction: vi.fn(),
}));
vi.mock(
  "../websites/recipe-website/editor/src/app/(recipes)/new-recipe/readAllActions",
  () => actions,
);
vi.mock("next/link", () => ({
  default: ({ href, children }: { href: string; children: unknown }) => (
    <a href={href}>{children as never}</a>
  ),
}));

const { default: ReadEverything } =
  await import("../websites/recipe-website/editor/src/app/(recipes)/new-recipe/ReadEverything");

const nothing = { status: "nothing" as const, said: "Nothing." };
const RESULT: ReadAllResult = {
  slug: "loaf",
  page: {
    status: "done",
    said: "Read.",
    source: { description: "A plain loaf." },
  },
  times: {
    status: "done",
    said: "30 min bake.",
    estimate: {
      fields: ["cookTime"],
      values: { cookTime: 30 },
      basis: "30 min bake",
      model: "stand-in",
    },
  },
  groups: { status: "failed", said: "The model did not answer." },
  uses: nothing,
  grams: nothing,
  nutrition: nothing,
  tags: { status: "done", said: "1 tag.", add: [{ tag: "bread", why: "x" }] },
};

const form = (over: Partial<ReadableForm["values"]> = {}): ReadableForm => ({
  values: { ...recipeToFormValues({ name: "Loaf" }, "loaf"), ...over },
  hasImage: true,
  hasVideo: false,
  unsaved: false,
});

function setup(readForm = () => form()) {
  const onAccept = vi.fn();
  render(
    <>
      <input aria-label="A field" />
      <ReadEverything
        slug="loaf"
        model="Claude"
        saveWords="save"
        readForm={readForm}
        onAccept={onAccept}
      />
    </>,
  );
  return onAccept;
}

const press = (name: string | RegExp) =>
  act(async () => {
    fireEvent.click(screen.getByRole("button", { name }));
  });

beforeEach(() => {
  vi.clearAllMocks();
  actions.readAllStartAction.mockResolvedValue({ job: "J", stored: false });
  actions.readAllResultAction.mockResolvedValue({ result: RESULT });
  actions.keepNutritionAction.mockResolvedValue({ ok: true });
});

describe("Read everything", () => {
  it("takes every part and saves in two presses", async () => {
    const onAccept = setup();
    await press("Read everything");
    const review = await screen.findByTestId("read-all-review");
    expect(
      within(review)
        .getAllByRole("checkbox")
        .every((box) => box.getAttribute("aria-checked") === "true"),
    ).toBe(true);
    /* The part that failed is said, beside the ones that did not. */
    expect(within(review).getByTestId("read-all-failed").textContent).toContain(
      "The model did not answer.",
    );
    expect(
      within(review).getByTestId("read-all-part-guess-times").dataset.from,
    ).toBe("guess");
    await press("Accept all 3 and save");
    expect(onAccept).toHaveBeenCalledTimes(1);
    const [taken, how] = onAccept.mock.calls[0];
    expect(how).toBe("save");
    expect(taken.values).toMatchObject({
      description: "A plain loaf.",
      cookTime: 30,
      tags: ["bread"],
    });
    expect(screen.queryByTestId("read-all-review")).toBeNull();
  });

  it("leaves a part out", async () => {
    const onAccept = setup();
    await press("Read everything");
    fireEvent.click(await screen.findByRole("checkbox", { name: /^Tags/ }));
    await press("Accept 2 and save");
    expect(onAccept.mock.calls[0][0].values.tags).toEqual([]);
  });

  it("waits behind a button for a person who is typing", async () => {
    setup();
    await press("Read everything");
    await waitFor(() => screen.getByTestId("read-all-review"));
    await press("Not now");
    screen.getByLabelText("A field").focus();
    actions.readAllStartAction.mockResolvedValue({ job: "K", stored: false });
    await press("Read again");
    screen.getByLabelText("A field").focus();
    await screen.findByRole("button", { name: "Review 3 parts" });
    expect(screen.queryByTestId("read-all-review")).toBeNull();
    await press("Review 3 parts");
    screen.getByTestId("read-all-review");
  });

  it("works the parts out again over the form at the accept", async () => {
    let now = form();
    const onAccept = setup(() => now);
    await press("Read everything");
    await screen.findByTestId("read-all-review");
    now = form({ description: "Typed since." });
    await press("Accept all 3 and save");
    expect(onAccept.mock.calls[0][0].values.description).toBe("Typed since.");
  });

  it("keeps the review open when the nutrition can't be kept", async () => {
    actions.readAllResultAction.mockResolvedValue({
      result: {
        ...RESULT,
        nutrition: {
          status: "done",
          said: "1 looked up.",
          model: "stand-in",
          values: [{ key: "loaf", each: { piece: 40 } }],
        },
      },
    });
    actions.keepNutritionAction.mockResolvedValue({ message: "Busy." });
    const onAccept = setup();
    await press("Read everything");
    await screen.findByTestId("read-all-review");
    await press("Accept all 4 and save");
    expect(screen.getByRole("alert").textContent).toContain("Busy.");
    expect(onAccept).not.toHaveBeenCalled();
  });

  it("says when there is nothing to add", async () => {
    actions.readAllResultAction.mockResolvedValue({
      result: { ...RESULT, page: nothing, times: nothing, tags: nothing },
    });
    setup();
    await press("Read everything");
    await waitFor(() =>
      expect(screen.getByTestId("read-everything-said").textContent).toContain(
        "Nothing to add. Not read this time: Groups",
      ),
    );
  });

  it("refuses another recipe's read", async () => {
    actions.readAllResultAction.mockResolvedValue({
      result: { ...RESULT, slug: "other" },
    });
    setup();
    await press("Read everything");
    await screen.findByText("That job isn't a read of this recipe.");
  });
});
