import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";

/*
 * 58d (D11): `/curator`'s wish chips — must/nice as a pressed toggle, edit
 * in place (focus to the field, back to Edit after), remove (focus to the
 * next chip), add, a follow-up's proposals marked with a way back, and Run
 * again sending the wishes as written. An outcome from before 58d (words,
 * not objects) still shows its chips.
 */
const { WishChips, wishesToSend } =
  await import("../websites/recipe-website/editor/src/curator/WishChips");
const { outcomeWishes } =
  await import("../websites/recipe-website/editor/controller/agent/wishes");
type Wish =
  import("../websites/recipe-website/editor/controller/agent/wishes").Wish;

const ASKED: Wish[] = [
  {
    id: "w1",
    text: "no dairy",
    kind: "nice",
    about: "diet",
    value: { op: "not", item: "dairy" },
    by: "ask",
  },
  {
    id: "w2",
    text: "made in the oven",
    kind: "must",
    about: "other",
    by: "follow-up",
    state: "proposed-add",
  },
  {
    id: "w3",
    text: "uses potatoes",
    kind: "must",
    about: "ingredient",
    by: "follow-up",
    state: "proposed-change",
    was: "includes potatoes",
  },
  {
    id: "w4",
    text: "slow cooker",
    kind: "nice",
    about: "other",
    by: "ask",
    state: "proposed-drop",
  },
];

const chips = () => screen.getAllByTestId("curator-wish");
const runAgain = () =>
  screen.getByRole("button", { name: "Run again with these wishes" });

describe("WishChips (58d)", () => {
  it("shows each wish with its kind and the follow-up's proposals marked", () => {
    render(<WishChips wishes={ASKED} onRunAgain={() => {}} />);
    const list = screen.getByRole("list", { name: "Wishes" });
    expect(within(list).getAllByRole("listitem")).toHaveLength(4);
    expect(
      screen.getByRole("button", { name: "Must: no dairy" }),
    ).toHaveAttribute("aria-pressed", "false");
    expect(
      screen.getByRole("button", { name: "Must: made in the oven" }),
    ).toHaveAttribute("aria-pressed", "true");
    expect(chips()[1]).toHaveAttribute("data-state", "proposed-add");
    expect(chips()[1]).toHaveTextContent("added by your follow-up");
    expect(chips()[2]).toHaveTextContent("includes potatoes");
    expect(chips()[2]).toHaveTextContent("uses potatoes");
    expect(chips()[2].querySelector("del")).toHaveTextContent(
      "includes potatoes",
    );
    /* Dropped: struck through, no toggle or edit, a way back. */
    expect(chips()[3].querySelector("del")).toHaveTextContent("slow cooker");
    expect(
      within(chips()[3]).queryByRole("button", { name: /^Edit/ }),
    ).toBeNull();
    expect(
      within(chips()[3]).getByRole("button", {
        name: "Keep it: “slow cooker”",
      }),
    ).toBeEnabled();
    /* Nothing changed yet: nothing to run again with. */
    expect(runAgain()).toBeDisabled();
  });

  it("edits in place: focus to the field, back to Edit after; Run again sends the wishes as written", () => {
    const sent = vi.fn();
    render(<WishChips wishes={ASKED} onRunAgain={sent} />);
    fireEvent.click(screen.getByRole("button", { name: "Edit “no dairy”" }));
    const field = screen.getByRole("textbox", { name: "Wish" });
    expect(field).toHaveFocus();
    expect(field).toHaveAttribute("maxLength", "80");
    fireEvent.change(field, { target: { value: "no cheese" } });
    fireEvent.submit(field.closest("form")!);
    const edit = screen.getByRole("button", { name: "Edit “no cheese”" });
    expect(edit).toHaveFocus();
    /* Flip it to must. */
    fireEvent.click(screen.getByRole("button", { name: "Must: no cheese" }));
    expect(
      screen.getByRole("button", { name: "Must: no cheese" }),
    ).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(runAgain());
    expect(sent).toHaveBeenCalledWith([
      { id: "w1", text: "no cheese", kind: "must", by: "you" },
      { id: "w2", text: "made in the oven", kind: "must", by: "follow-up" },
      { id: "w3", text: "uses potatoes", kind: "must", by: "follow-up" },
    ]);
  });

  it("Escape leaves an edit as it was, focus back on Edit", () => {
    render(<WishChips wishes={ASKED} onRunAgain={() => {}} />);
    fireEvent.click(screen.getByRole("button", { name: "Edit “no dairy”" }));
    const field = screen.getByRole("textbox", { name: "Wish" });
    fireEvent.change(field, { target: { value: "anything" } });
    fireEvent.keyDown(field, { key: "Escape" });
    expect(
      screen.getByRole("button", { name: "Edit “no dairy”" }),
    ).toHaveFocus();
    expect(runAgain()).toBeDisabled();
  });

  it("removes a wish (focus to the next chip), adds one, and undoes the follow-up's changes", () => {
    const sent = vi.fn();
    render(<WishChips wishes={ASKED} onRunAgain={sent} />);
    fireEvent.click(screen.getByRole("button", { name: "Remove “no dairy”" }));
    expect(
      screen.getByRole("button", { name: "Edit “made in the oven”" }),
    ).toHaveFocus();
    fireEvent.click(screen.getByRole("button", { name: "Add a wish" }));
    const field = screen.getByRole("textbox", { name: "New wish" });
    expect(field).toHaveFocus();
    fireEvent.change(field, { target: { value: "  under 30   minutes " } });
    /* Nice to have, not must. */
    fireEvent.click(
      within(screen.getByTestId("curator-wish-add")).getByRole("button", {
        name: "Must",
      }),
    );
    fireEvent.submit(field.closest("form")!);
    expect(screen.getByRole("button", { name: "Add a wish" })).toHaveFocus();
    /* The changed wish back to its earlier words; the dropped one kept. */
    fireEvent.click(
      screen.getByRole("button", {
        name: "Change it back: “includes potatoes”",
      }),
    );
    fireEvent.click(
      screen.getByRole("button", { name: "Keep it: “slow cooker”" }),
    );
    fireEvent.click(runAgain());
    expect(sent).toHaveBeenLastCalledWith([
      { id: "w2", text: "made in the oven", kind: "must", by: "follow-up" },
      { id: "w3", text: "includes potatoes", kind: "must", by: "follow-up" },
      { id: "w4", text: "slow cooker", kind: "nice", by: "ask" },
      { id: "you-1", text: "under 30 minutes", kind: "nice", by: "you" },
    ]);
    /* Undo all: the follow-up's added wish out, the rest as they were. */
    fireEvent.click(
      screen.getByRole("button", { name: "Undo the follow-up's changes" }),
    );
    expect(chips().map((chip) => chip.dataset.state ?? "")).toEqual([
      "",
      "",
      "",
    ]);
    expect(
      screen.queryByRole("button", { name: "Must: made in the oven" }),
    ).toBeNull();
  });

  it("a new wish never repeats an id after Run again (a second mount)", () => {
    const first: Wish[] = [
      {
        id: "you-1",
        text: "no dairy",
        kind: "must",
        about: "other",
        by: "you",
      },
    ];
    const sent = vi.fn();
    render(<WishChips wishes={first} onRunAgain={sent} />);
    fireEvent.click(screen.getByRole("button", { name: "Add a wish" }));
    const field = screen.getByRole("textbox", { name: "New wish" });
    fireEvent.change(field, { target: { value: "smoked" } });
    fireEvent.submit(field.closest("form")!);
    fireEvent.click(runAgain());
    expect(
      sent.mock.calls[0][0].map((wish: { id: string }) => wish.id),
    ).toEqual(["you-1", "you-2"]);
  });

  it("Reset closes the add form and clears the refused run's error; no Run button: focus goes to Add", () => {
    const cleared = vi.fn();
    render(
      <WishChips
        wishes={ASKED}
        onRunAgain={vi.fn()}
        error="refused"
        onResetError={cleared}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Remove “no dairy”" }));
    fireEvent.click(screen.getByRole("button", { name: "Add a wish" }));
    fireEvent.click(screen.getByRole("button", { name: "Reset" }));
    expect(cleared).toHaveBeenCalled();
    expect(screen.queryByTestId("curator-wish-add")).toBeNull();
    expect(screen.getByRole("button", { name: "Add a wish" })).toHaveFocus();
  });

  it("without Run again, undoing the follow-up's changes focuses Add a wish", () => {
    render(<WishChips wishes={ASKED} />);
    fireEvent.click(
      screen.getByRole("button", { name: "Undo the follow-up's changes" }),
    );
    expect(screen.getByRole("button", { name: "Add a wish" })).toHaveFocus();
  });

  it("an outcome from before 58d shows its words as chips (the migration)", () => {
    render(
      <WishChips
        wishes={outcomeWishes({
          constraints: ["made in the oven", "no dairy"],
          wishes: ["made in the oven"],
        })}
      />,
    );
    expect(chips().map((chip) => chip.dataset.kind)).toEqual(["must", "nice"]);
    expect(chips()[0]).toHaveTextContent("made in the oven");
    /* No Run again without a way to run. */
    expect(
      screen.queryByRole("button", { name: "Run again with these wishes" }),
    ).toBeNull();
  });

  it("with no wishes says so, and offers Add a wish", () => {
    render(<WishChips wishes={[]} onRunAgain={() => {}} />);
    expect(screen.getByTestId("curator-wishes")).toHaveTextContent(
      "None: each pick was judged by the dish alone.",
    );
    expect(screen.queryByRole("list", { name: "Wishes" })).toBeNull();
    expect(screen.getByRole("button", { name: "Add a wish" })).toBeEnabled();
  });

  it("sends only the wishes the run would use", () => {
    expect(wishesToSend(ASKED).map((wish) => wish.text)).toEqual([
      "no dairy",
      "made in the oven",
      "uses potatoes",
    ]);
  });
});

describe("WishChips on a plan (59c, Dc7)", () => {
  const PLAN: Wish[] = [
    {
      id: "w1",
      text: "about 2,000 calories a day",
      kind: "nice",
      about: "nutrient",
      value: { op: "is", amount: 2000, unit: "kcal", nutrient: "kcal" },
      by: "default",
    },
    {
      id: "w2",
      text: "vegetarian",
      kind: "must",
      about: "diet",
      value: { op: "is", item: "vegetarian" },
      by: "ask",
    },
    {
      id: "w3",
      text: "I skip breakfast",
      kind: "must",
      about: "slot",
      value: { op: "not", item: "breakfast" },
      by: "ask",
    },
    {
      id: "w4",
      text: "for 2",
      kind: "must",
      about: "people",
      value: { op: "is", amount: 2 },
      by: "ask",
    },
  ];

  it("gives a target and a diet the Must toggle; the meals and people shape the plan, said", () => {
    render(<WishChips mode="plan" wishes={PLAN} onRunAgain={() => {}} />);
    expect(
      screen.getByRole("button", { name: "Must: about 2,000 calories a day" }),
    ).toHaveAttribute("aria-pressed", "false");
    expect(
      screen.getByRole("button", { name: "Must: vegetarian" }),
    ).toHaveAttribute("aria-pressed", "true");
    for (const words of ["I skip breakfast", "for 2"]) {
      const chip = chips().find((each) => each.textContent?.includes(words))!;
      expect(within(chip).queryByRole("button", { name: /^Must:/ })).toBeNull();
      expect(within(chip).getByTestId("curator-wish-shapes")).toHaveTextContent(
        "shapes the plan",
      );
      expect(chip.dataset.kind).toBe("plan");
    }
    /* The default calories say so. */
    expect(
      within(chips()[0]).getByTestId("curator-wish-default"),
    ).toHaveTextContent("default");
    expect(screen.getByTestId("curator-wishes")).toHaveTextContent(
      "Otherwise nice to have: weighed, and said when the plan misses it.",
    );
  });

  it("toggles a plan chip's Must, and sends it as the person's", () => {
    const sent = vi.fn();
    render(<WishChips mode="plan" wishes={PLAN} onRunAgain={sent} />);
    fireEvent.click(
      screen.getByRole("button", { name: "Must: about 2,000 calories a day" }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Must: vegetarian" }));
    fireEvent.click(runAgain());
    expect(sent.mock.calls[0][0]).toEqual([
      {
        id: "w1",
        text: "about 2,000 calories a day",
        kind: "must",
        by: "you",
      },
      { id: "w2", text: "vegetarian", kind: "nice", by: "you" },
      { id: "w3", text: "I skip breakfast", kind: "must", by: "ask" },
      { id: "w4", text: "for 2", kind: "must", by: "ask" },
    ]);
  });

  it("gives the dinner share a Must and the default mark, and a cap chip none: it shapes the plan (60a)", () => {
    const wishes: Wish[] = [
      {
        id: "w1",
        text: "dinners with 600–800 calories",
        kind: "nice",
        about: "nutrient",
        by: "default",
      },
      {
        id: "w2",
        text: "each cook should last 3 meals",
        kind: "must",
        about: "leftovers",
        by: "ask",
      },
      {
        id: "w3",
        text: "cook once, eat up to 2 times",
        kind: "must",
        about: "leftovers",
        by: "ask",
      },
    ];
    render(<WishChips mode="plan" wishes={wishes} onRunAgain={() => {}} />);
    expect(
      screen.getByRole("button", {
        name: "Must: dinners with 600–800 calories",
      }),
    ).toHaveAttribute("aria-pressed", "false");
    expect(
      within(chips()[0]).getByTestId("curator-wish-default"),
    ).toHaveTextContent("default");
    for (const chip of chips().slice(1)) {
      expect(within(chip).queryByRole("button", { name: /^Must:/ })).toBeNull();
      expect(within(chip).getByTestId("curator-wish-shapes")).toHaveTextContent(
        "shapes the plan",
      );
    }
  });

  it("keeps a Must toggle on a typed “one pot meals”: it says no cap (60a review)", () => {
    const wishes: Wish[] = [
      {
        id: "w1",
        text: "one pot meals",
        kind: "nice",
        about: "other",
        by: "you",
      },
    ];
    render(<WishChips mode="plan" wishes={wishes} onRunAgain={() => {}} />);
    expect(
      screen.getByRole("button", { name: "Must: one pot meals" }),
    ).toHaveAttribute("aria-pressed", "false");
    expect(within(chips()[0]).queryByTestId("curator-wish-shapes")).toBeNull();
  });

  it("offers Must when adding a wish, but not for one that shapes the plan", () => {
    render(<WishChips mode="plan" wishes={PLAN} onRunAgain={() => {}} />);
    fireEvent.click(screen.getByRole("button", { name: "Add a wish" }));
    const add = screen.getByTestId("curator-wish-add");
    const field = within(add).getByRole("textbox", { name: "New wish" });
    fireEvent.change(field, { target: { value: "no fish" } });
    expect(within(add).getByRole("button", { name: "Must" })).toBeVisible();
    fireEvent.change(field, { target: { value: "no snacks" } });
    expect(within(add).queryByRole("button", { name: "Must" })).toBeNull();
  });
});

describe("WishChips with a quota over the set (62j)", () => {
  const QUOTAS: Wish[] = [
    {
      id: "w1",
      text: "2 × standard",
      kind: "nice",
      about: "set",
      value: { op: "at least", amount: 2, item: "standard" },
      by: "ask",
    },
    {
      id: "w2",
      text: "2 × non-standard",
      kind: "nice",
      about: "set",
      value: { op: "at least", amount: 2, item: "non-standard" },
      by: "ask",
    },
    { id: "w3", text: "varied", kind: "nice", about: "other", by: "ask" },
  ];

  it("shows a quota chip with no Must toggle, said in the legend", () => {
    render(<WishChips wishes={QUOTAS} onRunAgain={() => {}} />);
    for (const words of ["2 × standard", "2 × non-standard"]) {
      const chip = chips().find((each) => each.textContent?.includes(words))!;
      expect(chip.dataset.kind).toBe("set");
      expect(within(chip).queryByRole("button", { name: /^Must:/ })).toBeNull();
      expect(within(chip).getByTestId("curator-wish-set")).toHaveTextContent(
        "of the picks",
      );
    }
    /* A wish on each pick keeps its toggle. */
    expect(
      screen.getByRole("button", { name: "Must: varied" }),
    ).toHaveAttribute("aria-pressed", "false");
    expect(screen.getByTestId("curator-wishes")).toHaveTextContent(
      "A “2 ×” wish is how many of the picks are that kind, not something each pick meets, so it has no Must.",
    );
  });

  it("offers no Must for a typed “2 × …”, and adds it as a quota (62j review)", () => {
    const sent = vi.fn();
    render(<WishChips wishes={QUOTAS} onRunAgain={sent} />);
    fireEvent.click(screen.getByRole("button", { name: "Add a wish" }));
    const add = screen.getByTestId("curator-wish-add");
    const field = within(add).getByRole("textbox", { name: "New wish" });
    fireEvent.change(field, { target: { value: "no dairy" } });
    expect(within(add).getByRole("button", { name: "Must" })).toBeVisible();
    fireEvent.change(field, { target: { value: "1 × savory" } });
    expect(within(add).queryByRole("button", { name: "Must" })).toBeNull();
    fireEvent.submit(field.closest("form")!);
    const chip = chips().find((each) =>
      each.textContent?.includes("1 × savory"),
    )!;
    expect(chip.dataset.kind).toBe("set");
    fireEvent.click(runAgain());
    expect(sent).toHaveBeenCalledWith(
      expect.arrayContaining([
        expect.objectContaining({ text: "1 × savory", kind: "nice" }),
      ]),
    );
  });
});
