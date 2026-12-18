// @vitest-environment node
//
// 66b: the Suggestions page's ask composer — since 66e the curator's Build
// it panel's (moved from `/suggest`), with the choices kept with a run
// (`checkBuilt`) and the `?build=` the page opens it with (`buildParam`). Every control's wording is one
// the curator's own code already reads — so each composed ask is run back
// through those readers here: the intent guess (`guessAsk`, 51d), the days
// read (`isDaysAsk`, `readDaysWords`, 58e1/60a), the people (`servingsFor`,
// 53a), the kinds (`readPlanKind`, 63f), the online count (`askedCount`),
// the weeknight (`askTimeWish`, 63b) and the bound and hedged wishes
// (`boundInAsk`, 60b). The phrases each reader's own tests pin are cited.

import { describe, expect, it } from "vitest";
import {
  COUNT_BOUNDS,
  SUGGEST_KINDS,
  composeAsk,
  kindFits,
  BUILD_OPENS,
  BUILD_WISHES_MAX,
  buildParam,
  checkBuilt,
  choicesFrom,
  freshChoices,
  intentFor,
  specOf,
  startingSpec,
  wishReads,
  wishWords,
  type AskSpec,
} from "../websites/recipe-website/editor/controller/agent/askComposer";
import { guessAsk } from "../websites/recipe-website/editor/controller/agent/intents/guess";
import {
  isDaysAsk,
  kindIsDiet,
  readDaysWords,
} from "../websites/recipe-website/editor/controller/agent/intents/planDays";
import { servingsFor } from "../websites/recipe-website/editor/controller/agent/intents/plan";
import { askedCount } from "../websites/recipe-website/editor/controller/agent/intents/text";
import { askTimeWish } from "../websites/recipe-website/editor/controller/agent/intents/onlineFacts";
import { boundInAsk } from "../websites/recipe-website/editor/controller/agent/wishes";
import { readPlanKind } from "../websites/recipe-website/common/util/planKinds";

/* Thursday 17 December 2026, noon. */
const THURSDAY = new Date(2026, 11, 17, 12);

const spec = (over: Partial<AskSpec>): AskSpec => ({
  ...startingSpec(2),
  ...over,
});

describe("Tonight", () => {
  it("from what's on hand is the pantry's “what can I make” (54c)", () => {
    const { prompt, intent } = composeAsk(spec({ what: "tonight" }));
    expect(prompt).toBe("What can I make for dinner tonight?");
    expect(intent).toBe("pantry");
    /* guess.ts's pantry rule: "what (can|could) (i|we) (make|…)". */
    expect(guessAsk(prompt)?.id).toBe("pantry");
  });

  it("from my recipes is mine's “which of my” (51c)", () => {
    const { prompt, intent } = composeAsk(
      spec({ what: "tonight", onHand: false }),
    );
    expect(prompt).toBe("Which of my recipes would work for dinner tonight?");
    expect(intent).toBe("mine");
    /* guess.ts's mine rule: "which of my" (curatorIntents' mine asks). */
    expect(guessAsk(prompt)?.id).toBe("mine");
  });
});

describe("A few new dishes", () => {
  it("is online's “don't already have” with its count (51b, curatorIntents.test's “3 … I don't already have”)", () => {
    const { prompt, intent } = composeAsk(spec({ what: "dishes", count: 3 }));
    expect(prompt).toBe("Find 3 new recipes I don't already have");
    expect(intent).toBe("online");
    expect(guessAsk(prompt)?.id).toBe("online");
    expect(askedCount(prompt)).toBe(3);
    expect(askTimeWish(prompt)).toBeUndefined();
  });

  it("says one recipe, and reads weeknight as 45 minutes (63b, curatorOnlineWishFacts.test's “weeknight”)", () => {
    const one = composeAsk(spec({ what: "dishes", count: 1 })).prompt;
    expect(one).toBe("Find 1 new recipe I don't already have");
    expect(askedCount(one)).toBe(1);
    const quick = composeAsk(
      spec({ what: "dishes", count: 4, weeknight: true }),
    ).prompt;
    expect(quick).toBe("Find 4 new weeknight recipes I don't already have");
    expect(askedCount(quick)).toBe(4);
    expect(askTimeWish(quick)).toBe("weeknight");
    expect(guessAsk(quick)?.id).toBe("online");
  });

  it("binds each must with its own “made with” and hedges a nice with “maybe with” (60b, curatorWishes.test)", () => {
    const { prompt } = composeAsk(
      spec({
        what: "dishes",
        count: 2,
        wishes: [
          { text: "white beans", must: true },
          { text: "kale", must: true },
          { text: "smoked paprika", must: false },
        ],
      }),
    );
    expect(prompt).toBe(
      "Find 2 new recipes I don't already have, made with white beans, made with kale, maybe with smoked paprika",
    );
    expect(boundInAsk("white beans", prompt)).toBe(true);
    expect(boundInAsk("kale", prompt)).toBe(true);
    expect(boundInAsk("smoked paprika", prompt)).toBe(false);
    expect(askedCount(prompt)).toBe(2);
    expect(guessAsk(prompt)?.id).toBe("online");
  });

  /* 66b review: one "made with A and B" list is cut where an item isn't a
   * thing — "one pot", "make-ahead", a clause — and the musts after it
   * with it. Each must its own trigger holds them apart. */
  it.each([
    [["pasta", "one pot"]],
    [["kale", "make-ahead"]],
    [["chicken thighs", "something crunchy"]],
    [["fresh tomatoes", "brown butter", "white beans"]],
    [["2,000 kcal"]],
  ])("holds every must of %j", (musts) => {
    const { prompt } = composeAsk(
      spec({
        what: "dishes",
        count: 3,
        wishes: [
          ...musts.map((text) => ({ text, must: true })),
          { text: "smoked paprika", must: false },
        ],
      }),
    );
    for (const must of musts) expect(boundInAsk(must, prompt), must).toBe(true);
    expect(boundInAsk("smoked paprika", prompt)).toBe(false);
    expect(guessAsk(prompt)?.id).toBe("online");
    expect(askedCount(prompt)).toBe(3);
    expect(
      wishReads(
        spec({
          what: "dishes",
          wishes: musts.map((text) => ({ text, must: true })),
        }),
        prompt,
      ).every((wish) => wish.held),
    ).toBe(true);
  });

  it("says when a must is read as nice to have, and keeps the others", () => {
    const wishes = [
      { text: "a sauce that's creamy", must: true },
      { text: "kale", must: true },
      { text: "lemon", must: false },
    ];
    const { prompt } = composeAsk(spec({ what: "dishes", count: 3, wishes }));
    expect(prompt).toBe(
      "Find 3 new recipes I don't already have, made with a sauce that's creamy, made with kale, maybe with lemon",
    );
    expect(
      wishReads(spec({ wishes }), prompt).map((wish) => [wish.text, wish.held]),
    ).toEqual([
      ["a sauce that's creamy", false],
      ["kale", true],
      ["lemon", true],
    ]);
    /* The curator's own read, which the chip follows. */
    expect(boundInAsk("a sauce that's creamy", prompt)).toBe(false);
    expect(boundInAsk("kale", prompt)).toBe(true);
  });

  it("keeps a wish's words to one clause, and a number's comma or point", () => {
    expect(wishWords("  beans, kale; and. more\n ")).toBe(
      "beans kale and more",
    );
    expect(wishWords("2,000 kcal")).toBe("2,000 kcal");
    expect(wishWords("1.5 cups of rice.")).toBe("1.5 cups of rice");
    const { prompt } = composeAsk(
      spec({
        what: "dishes",
        count: 3,
        wishes: [{ text: " , ", must: true }],
      }),
    );
    expect(prompt).toBe("Find 3 new recipes I don't already have");
  });
});

describe("A week of dinners", () => {
  it("is a one-meal days plan for the people (58e1, 60a; curatorPlanDays.test's “five … dinners this week”)", () => {
    const { prompt, intent } = composeAsk(
      spec({ what: "week", count: 5, people: 2 }),
    );
    expect(prompt).toBe("Plan 5 dinners this week for 2");
    expect(intent).toBe("plan");
    expect(guessAsk(prompt)?.id).toBe("plan");
    expect(isDaysAsk(prompt)).toBe(true);
    expect(readDaysWords(prompt, THURSDAY)).toMatchObject({
      days: 5,
      people: 2,
      slots: ["dinner"],
    });
    /* 53a's "for N" (plan.ts's `servingsFor`). */
    expect(servingsFor(prompt)).toBe(2);
  });

  it("carries the kinds as quotas (63f, curatorPlanKinds.test)", () => {
    const { prompt } = composeAsk(
      spec({
        what: "week",
        count: 5,
        people: 4,
        kinds: ["fish twice", "a bean or lentil dinner"],
      }),
    );
    expect(prompt).toBe(
      "Plan 5 dinners this week for 4, fish twice, a bean or lentil dinner",
    );
    expect(guessAsk(prompt)?.id).toBe("plan");
    const read = readDaysWords(prompt, THURSDAY);
    expect(read).toMatchObject({ days: 5, people: 4, slots: ["dinner"] });
    expect(read.wishes.map((wish) => [wish.text, wish.kind])).toEqual(
      expect.arrayContaining([
        ["fish twice", "must"],
        ["a bean or lentil dinner", "must"],
      ]),
    );
  });

  it("says one dinner as a day of dinners, and drops a kind it doesn't offer", () => {
    /* 66b review: "1 dinner this week" read as a 7-day week — the count
     * reads plurals only. */
    expect(
      composeAsk(spec({ what: "week", count: 1, kinds: ["fish forever"] }))
        .prompt,
    ).toBe("Plan 1 day of dinners for 2");
  });

  it("leaves out a kind that needs more dinners than there are, and says a vegetarian count over every dinner is the plan's diet", () => {
    const all = [...SUGGEST_KINDS];
    expect(
      composeAsk(spec({ what: "week", count: 1, kinds: all })).prompt,
    ).toBe(
      "Plan 1 day of dinners for 2, a bean or lentil dinner, lots of greens",
    );
    const { fits, total } = kindFits(all, 2);
    expect(fits.filter((fit) => fit.over)).toEqual([]);
    /* fish 2 + bean 1 + meatless 2: more than 2 dinners hold. */
    expect(total).toBe(5);
    for (const count of [1, 2, 3, 5]) {
      const { prompt } = composeAsk(
        spec({ what: "week", count, kinds: ["a couple of meatless nights"] }),
      );
      const read = readDaysWords(prompt, THURSDAY);
      const diet = kindFits(["a couple of meatless nights"], count).fits.find(
        (fit) => fit.kind === "a couple of meatless nights",
      )?.diet;
      /* The planner's own rule, where the kind is in the ask. */
      if (prompt.includes("meatless")) {
        expect(diet, String(count)).toBe(
          kindIsDiet("a couple of meatless nights", read),
        );
      } else {
        expect(count).toBe(1);
      }
    }
  });
});

/* 66b review: every count the steppers offer reads back as that many
 * days, the right meals and the people — and as a days plan. */
describe.each([
  ["week", ["dinner"]],
  ["days", undefined],
] as const)("%s: counts 1–7 read back", (what, slots) => {
  it.each([1, 2, 3, 4, 5, 6, 7])("%i", (count) => {
    const { prompt, intent } = composeAsk(spec({ what, count, people: 3 }));
    expect(intent).toBe("plan");
    expect(isDaysAsk(prompt), prompt).toBe(true);
    expect(guessAsk(prompt)?.id).toBe("plan");
    const read = readDaysWords(prompt, THURSDAY);
    expect(read.days, prompt).toBe(count);
    expect(read.people).toBe(3);
    expect(servingsFor(prompt)).toBe(3);
    if (slots) expect(read.slots).toEqual(slots);
    else expect(read.slots).toContain("dinner");
    if (!slots) expect(read.slots.length).toBeGreaterThan(1);
  });
});

describe("Whole days", () => {
  it("is a days plan of My days' meals (58e1; curatorPlanDays.test's “Plan 5 days for 2 of us”)", () => {
    const { prompt, intent } = composeAsk(
      spec({ what: "days", count: 5, people: 2, kinds: ["lots of greens"] }),
    );
    expect(prompt).toBe("Plan 5 days for 2, lots of greens");
    expect(intent).toBe("plan");
    expect(guessAsk(prompt)?.id).toBe("plan");
    expect(isDaysAsk(prompt)).toBe(true);
    const read = readDaysWords(prompt, THURSDAY);
    expect(read).toMatchObject({ days: 5, people: 2 });
    /* A weight, not a count: weighed (63f's "lots of greens" is nice). */
    expect(
      read.wishes.find((wish) => wish.text === "lots of greens")?.kind,
    ).toBe("nice");
  });

  it("bounds the counts and the people", () => {
    expect(
      composeAsk(spec({ what: "days", count: 40, people: 0 })).prompt,
    ).toBe(`Plan ${COUNT_BOUNDS.days.max} days for 1`);
    expect(composeAsk(spec({ what: "dishes", count: 99 })).prompt).toBe(
      "Find 10 new recipes I don't already have",
    );
  });
});

describe("the kinds", () => {
  it("offers only kinds the curator reads", () => {
    for (const kind of SUGGEST_KINDS) {
      expect(readPlanKind(kind), kind).toBeDefined();
    }
  });
});

describe("the choices kept with a run (66e)", () => {
  const built: AskSpec = {
    what: "dishes",
    count: 4,
    people: 2,
    onHand: true,
    weeknight: true,
    wishes: [
      { text: "white beans", must: true },
      { text: "a crisp topping", must: false },
    ],
    kinds: [],
  };

  it("reads back exactly what the panel sent, through JSON", () => {
    const back = checkBuilt(JSON.parse(JSON.stringify(built)));
    expect(back).toEqual(built);
    expect(composeAsk(back!)).toEqual(composeAsk(built));
    const week = spec({ what: "week", count: 3, kinds: ["fish twice"] });
    expect(checkBuilt(week)).toEqual(week);
  });

  it("keeps only the panel's own fields", () => {
    expect(checkBuilt({ ...built, extra: "x" })).toEqual(built);
  });

  it.each([
    ["not an object", "dishes"],
    ["an array", [built]],
    ["null", null],
    ["an unknown choice", { ...built, what: "brunch" }],
    ["a count past its bounds", { ...built, count: 11 }],
    ["a count that isn't whole", { ...built, count: 2.5 }],
    ["tonight's count other than one", { ...built, what: "tonight", count: 3 }],
    ["people past My days' bounds", { ...built, people: 13 }],
    ["a flag that isn't true or false", { ...built, weeknight: "yes" }],
    ["a kind not offered", { ...built, kinds: ["pizza night"] }],
    ["a kind twice", { ...built, kinds: ["fish twice", "fish twice"] }],
    ["a wish with no words", { ...built, wishes: [{ text: " ", must: true }] }],
    [
      "a wish too long",
      { ...built, wishes: [{ text: "x".repeat(61), must: true }] },
    ],
    ["a wish's must missing", { ...built, wishes: [{ text: "beans" }] }],
    [
      "too many wishes",
      {
        ...built,
        wishes: Array.from({ length: BUILD_WISHES_MAX + 1 }, (_, index) => ({
          text: `wish ${index}`,
          must: false,
        })),
      },
    ],
  ])("refuses %s", (_, value) => {
    expect(checkBuilt(value)).toBeUndefined();
  });

  it("names the intents the opening chips run as", () => {
    for (const [chip, what] of Object.entries(BUILD_OPENS)) {
      const intent = intentFor({ what: what!, onHand: true });
      expect(intent, chip).toBe(chip);
    }
  });

  it("reads ?build= as a chip or a choice, and nothing else", () => {
    expect(buildParam("plan")).toBe("week");
    expect(buildParam("online")).toBe("dishes");
    expect(buildParam("pantry")).toBe("tonight");
    for (const what of ["week", "days", "dishes", "tonight"] as const) {
      expect(buildParam(what)).toBe(what);
    }
    for (const other of [undefined, "", "mine", "any", "toString", "x"]) {
      expect(buildParam(other)).toBeUndefined();
    }
  });
});

describe("the panel's choices and a run's `built` (66e review)", () => {
  /* Each of the four choices, with everything it shows set off its
   * defaults: Tonight from what's on hand, a few dishes with wishes (one a
   * Must) and weeknight, a week of dinners with kinds, whole days. */
  const specs: AskSpec[] = [
    spec({ what: "tonight", count: 1, onHand: true }),
    spec({
      what: "dishes",
      count: 5,
      weeknight: true,
      wishes: [
        { text: "white beans", must: true },
        { text: "a crisp topping", must: false },
      ],
    }),
    spec({ what: "week", count: 6, people: 3, kinds: ["fish twice"] }),
    spec({ what: "days", count: 4, people: 2, kinds: ["lots of greens"] }),
  ];

  it.each(specs.map((one) => [one.what, one] as const))(
    "%s: the panel's choices from a run's spec give that spec back, through JSON",
    (_what, one) => {
      const sent = specOf(choicesFrom(one, 7));
      expect(sent).toEqual(one);
      const back = checkBuilt(JSON.parse(JSON.stringify(sent)));
      expect(back).toEqual(one);
      const again = choicesFrom(back!, 7);
      expect(again).toEqual(choicesFrom(one, 7));
      expect(composeAsk(specOf(again))).toEqual(composeAsk(one));
    },
  );

  it("keeps each choice's own count while another is shown, and Plan meals' last pick", () => {
    const days = choicesFrom(specs[3]!, 1);
    expect(days.plan).toBe("days");
    const dishes = specOf({ ...days, what: "dishes" });
    expect(dishes.count).toBe(COUNT_BOUNDS.dishes.start);
    expect(specOf({ ...days, what: "days" }).count).toBe(4);
    expect(specOf(freshChoices("tonight", 2, 0)).count).toBe(1);
  });
});
