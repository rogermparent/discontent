// @vitest-environment node
//
// 66b: the Suggestions page's ask composer. Every control's wording is one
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
  startingSpec,
  suggestHref,
  wishWords,
  type AskSpec,
} from "../websites/recipe-website/editor/controller/suggest/askComposer";
import { guessAsk } from "../websites/recipe-website/editor/controller/agent/intents/guess";
import {
  isDaysAsk,
  readDaysWords,
} from "../websites/recipe-website/editor/controller/agent/intents/planDays";
import { servingsFor } from "../websites/recipe-website/editor/controller/agent/intents/plan";
import { askedCount } from "../websites/recipe-website/editor/controller/agent/intents/text";
import { askTimeWish } from "../websites/recipe-website/editor/controller/agent/intents/onlineFacts";
import { boundInAsk } from "../websites/recipe-website/editor/controller/agent/wishes";
import { readPlanKind } from "../websites/recipe-website/common/util/planKinds";
import { curatorHref } from "../websites/recipe-website/editor/controller/agent/handoff";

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

  it("binds a must with “made with” and hedges a nice with “maybe with” (60b, curatorWishes.test)", () => {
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
      "Find 2 new recipes I don't already have, made with white beans and kale, maybe with smoked paprika",
    );
    expect(boundInAsk("white beans", prompt)).toBe(true);
    expect(boundInAsk("kale", prompt)).toBe(true);
    expect(boundInAsk("smoked paprika", prompt)).toBe(false);
    expect(askedCount(prompt)).toBe(2);
    expect(guessAsk(prompt)?.id).toBe("online");
  });

  it("keeps a wish's words to one clause", () => {
    expect(wishWords("  beans, kale; and. more\n ")).toBe(
      "beans kale and more",
    );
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

  it("says one dinner, and drops a kind it doesn't offer", () => {
    expect(
      composeAsk(spec({ what: "week", count: 1, kinds: ["fish forever"] }))
        .prompt,
    ).toBe("Plan 1 dinner this week for 2");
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

describe("the kinds and the hand-off", () => {
  it("offers only kinds the curator reads", () => {
    for (const kind of SUGGEST_KINDS) {
      expect(readPlanKind(kind), kind).toBeDefined();
    }
  });

  it("opens /curator filled in with the intent picked, as 66a's hand-off", () => {
    const { prompt, intent } = composeAsk(spec({ what: "week" }));
    expect(suggestHref(prompt, intent)).toBe(curatorHref(prompt));
    expect(suggestHref(prompt, intent)).toBe(
      "/curator?prompt=Plan%205%20dinners%20this%20week%20for%202&intent=plan",
    );
    expect(suggestHref("  ")).toBe("/curator");
  });
});
