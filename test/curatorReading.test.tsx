import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";

/*
 * "Just ask": `/curator`'s "How I read it" — a run's kind, how many, and each
 * wish it read (58d's chips) as parts to tap. One panel at a time: a number
 * has − and +, a wish its words, Must and Remove. The kind asks again at
 * once; the rest wait for "Ask again with these changes", which sends the
 * wishes as written (and the count, when it changed). A follow-up's
 * proposals are marked with a way back. An outcome from before 58d (words,
 * not objects) still shows its parts.
 */
const { Reading, numbered, wishesToSend } =
  await import("../websites/recipe-website/editor/src/curator/Reading");
const { recount } =
  await import("../websites/recipe-website/editor/src/curator/recount");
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

const parts = () => screen.getAllByTestId("curator-wish");
const part = (words: string) =>
  within(parts().find((each) => each.textContent?.includes(words))!).getByRole(
    "button",
  );
const panel = () => screen.getByTestId("curator-tile-panel");
const again = () =>
  screen.getByRole("button", { name: "Ask again with these changes" });
const noAgain = () =>
  screen.queryByRole("button", { name: "Ask again with these changes" });
const add = () => screen.getByRole("button", { name: "Add" });

describe("How I read it: the wishes", () => {
  it("shows each part with the follow-up's proposals marked, and nothing to ask again with yet", () => {
    render(<Reading wishes={ASKED} onAskAgain={() => {}} />);
    expect(parts()).toHaveLength(4);
    expect(within(parts()[0]).queryByTestId("curator-wish-must")).toBeNull();
    expect(
      within(parts()[1]).getByTestId("curator-wish-must"),
    ).toBeInTheDocument();
    expect(parts()[1]).toHaveAttribute("data-state", "proposed-add");
    expect(parts()[1]).toHaveTextContent("added by your follow-up");
    expect(parts()[2].querySelector("del")).toHaveTextContent(
      "includes potatoes",
    );
    expect(parts()[2]).toHaveTextContent("uses potatoes");
    expect(parts()[3].querySelector("del")).toHaveTextContent("slow cooker");
    expect(screen.queryByTestId("curator-tile-panel")).toBeNull();
    expect(noAgain()).toBeNull();
  });

  it("opens one part at a time, focus staying on it, and closes on a second tap", () => {
    render(<Reading wishes={ASKED} onAskAgain={() => {}} />);
    part("no dairy").focus();
    fireEvent.click(part("no dairy"));
    expect(part("no dairy")).toHaveAttribute("aria-expanded", "true");
    expect(part("no dairy")).toHaveAttribute("aria-controls", panel().id);
    /* A phone's keyboard stays down until they tap the field. */
    expect(part("no dairy")).toHaveFocus();
    fireEvent.click(part("made in the oven"));
    expect(part("no dairy")).toHaveAttribute("aria-expanded", "false");
    expect(panel()).toHaveAccessibleName("Change “made in the oven”");
    fireEvent.click(part("made in the oven"));
    expect(screen.queryByTestId("curator-tile-panel")).toBeNull();
  });

  it("changes a wish's words and its Must; Ask again sends the wishes as written", () => {
    const sent = vi.fn();
    render(<Reading wishes={ASKED} onAskAgain={sent} />);
    fireEvent.click(part("no dairy"));
    const field = within(panel()).getByRole("textbox", {
      name: "In your words",
    });
    expect(field).toHaveValue("no dairy");
    expect(field).toHaveAttribute("maxLength", "80");
    fireEvent.change(field, { target: { value: "no cheese" } });
    fireEvent.submit(field.closest("form")!);
    expect(part("no cheese")).toHaveFocus();
    fireEvent.click(part("no cheese"));
    const must = within(panel()).getByRole("button", {
      name: "Must: no cheese",
    });
    expect(must).toHaveAttribute("aria-pressed", "false");
    expect(must).toHaveAccessibleDescription(
      "Nice to have: weighed, and a pick may miss it.",
    );
    fireEvent.click(must);
    expect(must).toHaveAttribute("aria-pressed", "true");
    expect(must).toHaveAccessibleDescription("Every pick meets it.");
    fireEvent.click(again());
    expect(sent).toHaveBeenCalledWith(
      [
        { id: "w1", text: "no cheese", kind: "must", by: "you" },
        { id: "w2", text: "made in the oven", kind: "must", by: "follow-up" },
        { id: "w3", text: "uses potatoes", kind: "must", by: "follow-up" },
      ],
      undefined,
    );
  });

  it("Escape leaves a part as it was, focus back on it", () => {
    render(<Reading wishes={ASKED} onAskAgain={() => {}} />);
    fireEvent.click(part("no dairy"));
    const field = within(panel()).getByRole("textbox");
    fireEvent.change(field, { target: { value: "anything" } });
    fireEvent.keyDown(field, { key: "Escape" });
    expect(part("no dairy")).toHaveFocus();
    expect(noAgain()).toBeNull();
  });

  it("Escape closes the panel from the part that opened it, where focus stays", () => {
    render(<Reading wishes={ASKED} onAskAgain={() => {}} />);
    part("no dairy").focus();
    fireEvent.click(part("no dairy"));
    fireEvent.keyDown(document.activeElement!, { key: "Escape" });
    expect(screen.queryByTestId("curator-tile-panel")).toBeNull();
    expect(part("no dairy")).toHaveFocus();
  });

  it("removes a part (focus to the next), adds one, and undoes the follow-up's changes", () => {
    const sent = vi.fn();
    render(<Reading wishes={ASKED} onAskAgain={sent} />);
    fireEvent.click(part("no dairy"));
    fireEvent.click(screen.getByRole("button", { name: "Remove “no dairy”" }));
    expect(part("made in the oven")).toHaveFocus();
    fireEvent.click(add());
    const field = screen.getByRole("textbox", { name: "What else?" });
    expect(field).toHaveFocus();
    fireEvent.change(field, { target: { value: "  under 30   minutes " } });
    /* Nice to have, not must. */
    fireEvent.click(within(panel()).getByRole("button", { name: "Must" }));
    fireEvent.submit(field.closest("form")!);
    expect(add()).toHaveFocus();
    /* The changed wish back to its earlier words; the dropped one kept. */
    fireEvent.click(part("uses potatoes"));
    fireEvent.click(
      screen.getByRole("button", {
        name: "Change it back: “includes potatoes”",
      }),
    );
    fireEvent.click(part("slow cooker"));
    expect(within(panel()).queryByRole("textbox")).toBeNull();
    fireEvent.click(
      screen.getByRole("button", { name: "Keep it: “slow cooker”" }),
    );
    fireEvent.click(again());
    expect(sent.mock.lastCall?.[0]).toEqual([
      { id: "w2", text: "made in the oven", kind: "must", by: "follow-up" },
      { id: "w3", text: "includes potatoes", kind: "must", by: "follow-up" },
      { id: "w4", text: "slow cooker", kind: "nice", by: "ask" },
      { id: "you-1", text: "under 30 minutes", kind: "nice", by: "you" },
    ]);
    fireEvent.click(
      screen.getByRole("button", { name: "Undo the follow-up's changes" }),
    );
    expect(parts().map((each) => each.dataset.state ?? "")).toEqual([
      "",
      "",
      "",
    ]);
    expect(again()).toHaveFocus();
  });

  it("a new part never repeats an id after asking again (a second mount)", () => {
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
    render(<Reading wishes={first} onAskAgain={sent} />);
    fireEvent.click(add());
    const field = screen.getByRole("textbox", { name: "What else?" });
    fireEvent.change(field, { target: { value: "smoked" } });
    fireEvent.submit(field.closest("form")!);
    fireEvent.click(again());
    expect(
      sent.mock.calls[0][0].map((wish: { id: string }) => wish.id),
    ).toEqual(["you-1", "you-2"]);
  });

  it("Put it back undoes every change and clears the refused run's error", () => {
    const cleared = vi.fn();
    render(
      <Reading
        wishes={ASKED}
        onAskAgain={vi.fn()}
        error="refused"
        onResetError={cleared}
      />,
    );
    expect(screen.getByRole("alert")).toHaveTextContent("refused");
    fireEvent.click(part("no dairy"));
    fireEvent.click(screen.getByRole("button", { name: "Remove “no dairy”" }));
    fireEvent.click(add());
    fireEvent.click(screen.getByRole("button", { name: "Put it back" }));
    expect(cleared).toHaveBeenCalled();
    expect(parts()).toHaveLength(4);
    expect(screen.queryByTestId("curator-tile-panel")).toBeNull();
    expect(noAgain()).toBeNull();
    expect(add()).toHaveFocus();
  });

  it("an outcome from before 58d shows its words as parts, and nothing to ask again with", () => {
    render(
      <Reading
        wishes={outcomeWishes({
          constraints: ["made in the oven", "no dairy"],
          wishes: ["made in the oven"],
        })}
      />,
    );
    expect(parts().map((each) => each.dataset.kind)).toEqual(["must", "nice"]);
    fireEvent.click(part("no dairy"));
    fireEvent.click(screen.getByRole("button", { name: "Must: no dairy" }));
    expect(noAgain()).toBeNull();
  });

  it("sends only the wishes the run would use", () => {
    expect(wishesToSend(ASKED).map((wish) => wish.text)).toEqual([
      "no dairy",
      "made in the oven",
      "uses potatoes",
    ]);
  });
});

describe("How I read it: a plan (59c, Dc7)", () => {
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
    {
      id: "w5",
      text: "5 days",
      kind: "must",
      about: "days",
      value: { op: "is", amount: 5 },
      by: "ask",
    },
  ];

  it("gives a target and a diet Must; a meal shapes the plan, said", () => {
    render(<Reading mode="plan" wishes={PLAN} onAskAgain={() => {}} />);
    expect(
      within(parts()[0]).getByTestId("curator-wish-default"),
    ).toHaveTextContent("default");
    fireEvent.click(part("about 2,000 calories"));
    expect(
      within(panel()).getByRole("button", {
        name: "Must: about 2,000 calories a day",
      }),
    ).toHaveAccessibleDescription(
      "Nice to have: weighed, and said when the plan misses it.",
    );
    fireEvent.click(part("I skip breakfast"));
    expect(parts()[2].dataset.kind).toBe("plan");
    expect(within(panel()).queryByRole("button", { name: /^Must/ })).toBeNull();
    expect(screen.getByTestId("curator-wish-shapes")).toHaveTextContent(
      "This shapes the plan itself.",
    );
  });

  it("changes the days and the people with − and +, never by typing", () => {
    const sent = vi.fn();
    render(<Reading mode="plan" wishes={PLAN} onAskAgain={sent} />);
    fireEvent.click(part("for 2"));
    expect(within(panel()).queryByRole("textbox")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "More people" }));
    fireEvent.click(part("5 days"));
    fireEvent.click(screen.getByRole("button", { name: "Fewer days" }));
    expect(part("for 3")).toBeInTheDocument();
    expect(part("4 days")).toHaveAttribute("aria-expanded", "true");
    fireEvent.click(again());
    expect(sent.mock.lastCall?.[0]).toEqual([
      expect.objectContaining({ id: "w1" }),
      expect.objectContaining({ id: "w2" }),
      { id: "w3", text: "I skip breakfast", kind: "must", by: "ask" },
      { id: "w4", text: "for 3", kind: "must", by: "you" },
      { id: "w5", text: "4 days", kind: "must", by: "you" },
    ]);
  });

  it("reads only the curator's own two numbers as numbers", () => {
    expect(numbered("1 day")?.value).toBe(1);
    expect(numbered("1 day")?.say(2)).toBe("2 days");
    expect(numbered("for 12")?.value).toBe(12);
    expect(numbered("each cook should last 3 meals")).toBeUndefined();
    expect(numbered("dinners with 600–800 calories")).toBeUndefined();
    expect(numbered("weekdays")).toBeUndefined();
  });

  it("offers Must when adding, but not for one that shapes the plan", () => {
    render(<Reading mode="plan" wishes={PLAN} onAskAgain={() => {}} />);
    fireEvent.click(add());
    const field = screen.getByRole("textbox", { name: "What else?" });
    fireEvent.change(field, { target: { value: "no fish" } });
    expect(within(panel()).getByRole("button", { name: "Must" })).toBeVisible();
    fireEvent.change(field, { target: { value: "no snacks" } });
    expect(within(panel()).queryByRole("button", { name: "Must" })).toBeNull();
  });
});

describe("How I read it: a quota over the set (62j)", () => {
  const QUOTAS: Wish[] = [
    {
      id: "w1",
      text: "2 × standard",
      kind: "nice",
      about: "set",
      value: { op: "at least", amount: 2, item: "standard" },
      by: "ask",
    },
    { id: "w3", text: "varied", kind: "nice", about: "other", by: "ask" },
  ];

  it("has no Must, said; one typed is a quota too", () => {
    const sent = vi.fn();
    render(<Reading wishes={QUOTAS} onAskAgain={sent} />);
    fireEvent.click(part("2 × standard"));
    expect(parts()[0].dataset.kind).toBe("set");
    expect(within(panel()).queryByRole("button", { name: /^Must/ })).toBeNull();
    expect(screen.getByTestId("curator-wish-set")).toHaveTextContent(
      "How many of the picks are this kind, not something each one meets.",
    );
    fireEvent.click(add());
    const field = screen.getByRole("textbox", { name: "What else?" });
    fireEvent.change(field, { target: { value: "1 × savory" } });
    expect(within(panel()).queryByRole("button", { name: "Must" })).toBeNull();
    fireEvent.submit(field.closest("form")!);
    fireEvent.click(again());
    expect(sent.mock.lastCall?.[0]).toContainEqual({
      id: "you-1",
      text: "1 × savory",
      kind: "nice",
      by: "you",
    });
  });
});

describe("How I read it: the kind and the count", () => {
  const choice = { id: "online", by: "rules", why: "you said so" } as const;

  it("asks again as another kind at once, and not while the run is live", () => {
    const picked = vi.fn();
    const { rerender } = render(
      <Reading kind={{ choice, live: true, onPick: picked, busy: false }} />,
    );
    /* No wishes for this kind of ask (yet): nothing to add. */
    expect(screen.queryByRole("button", { name: "Add" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "New ones online" }));
    expect(
      screen.getByRole("button", { name: "Search my recipes" }),
    ).toBeDisabled();
    rerender(
      <Reading kind={{ choice, live: false, onPick: picked, busy: false }} />,
    );
    expect(
      screen.getByRole("button", { name: "Find new recipes online" }),
    ).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(
      screen.getByRole("button", { name: "Find new recipes online" }),
    );
    expect(picked).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Search my recipes" }));
    expect(picked).toHaveBeenCalledWith("mine");
  });

  it("sends the count only when it changed", () => {
    const sent = vi.fn();
    render(<Reading count={3} wishes={[]} onAskAgain={sent} />);
    fireEvent.click(screen.getByRole("button", { name: "3 recipes" }));
    fireEvent.click(screen.getByRole("button", { name: "More recipes" }));
    fireEvent.click(again());
    expect(sent).toHaveBeenCalledWith([], 4);
    fireEvent.click(screen.getByRole("button", { name: "Fewer recipes" }));
    expect(noAgain()).toBeNull();
  });
});

describe("recount: the same ask for another number", () => {
  it.each([
    [
      "3 pulled pork recipes I don't already have",
      5,
      "5 pulled pork recipes I don't already have",
    ],
    ["Find three new soup ideas", 1, "Find 1 new soup ideas"],
    ["a couple of lentil dishes", 4, "4 lentil dishes"],
    ["Find a few new recipes", 2, "Find 2 new recipes"],
    [
      "3 new recipes for 30 minute dinners",
      6,
      "6 new recipes for 30 minute dinners",
    ],
  ])("%s → %i", (ask, count, next) => {
    expect(recount(ask, count)).toBe(next);
  });

  it("leaves an ask that names no count alone", () => {
    expect(recount("new weeknight recipes", 4)).toBeUndefined();
    expect(recount("3 new recipes", 3)).toBe("3 new recipes");
  });
});
