import { afterEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";

/*
 * 54a review (finding 1): `/curator`'s "Review before it saves" panel for
 * a held import whose slug is taken — the open loop's and a follow-up's,
 * which no result card shows. It says what holds the slug and offers
 * "Import as <slug>-<site>" unticked; Save sends the choice as `suffix`
 * with the slug shown, and skips it when left unticked; a `slug_conflict`
 * failure says what holds it and offers the retry. The editor is a stubbed
 * `fetch` (no editor, no model).
 */

vi.mock("next/link", () => ({
  default: ({ href, children }: { href: string; children: unknown }) => (
    <a href={href}>{children as never}</a>
  ),
}));

const { ReviewPanel, detailLine } =
  await import("../websites/recipe-website/editor/src/curator/ReviewPanel");
type CuratorReview =
  import("../websites/recipe-website/editor/controller/agent/review").CuratorReview;
type CuratorReviewCall =
  import("../websites/recipe-website/editor/controller/agent/review").CuratorReviewCall;

afterEach(() => {
  vi.unstubAllGlobals();
});

const RUN = "01JD54AREVIEWPANEL00000001";
const SLUG = "croquetas-de-jamon";
const OFFER = "croquetas-de-jamon-thenoshery";

const TAKEN: CuratorReviewCall = {
  id: "toolu_taken",
  job: RUN,
  tool: "recipe_import",
  phrase: "Import a recipe from thenoshery.com",
  input: { url: "https://thenoshery.com/croquetas/" },
  held: {
    url: "https://thenoshery.com/croquetas/",
    slug: SLUG,
    name: "Croquetas de Jamón",
  },
  state: "pending",
  taken: {
    slug: SLUG,
    name: "Grandma's Ham Fritters",
    site: "asassyspoon.com",
  },
  offerSlug: OFFER,
};
const PLAIN: CuratorReviewCall = {
  id: "toolu_plain",
  job: RUN,
  tool: "recipe_import",
  phrase: "Import a recipe from example.com",
  input: { url: "https://example.com/apple-pie" },
  held: {
    url: "https://example.com/apple-pie",
    slug: "apple-pie",
    name: "Apple Pie",
  },
  state: "pending",
};
const FAILED: CuratorReviewCall = {
  id: "toolu_failed",
  job: RUN,
  tool: "recipe_import",
  phrase: "Import a recipe from sallysbakingaddiction.com",
  input: { url: "https://sallysbakingaddiction.com/pie/" },
  held: {
    url: "https://sallysbakingaddiction.com/pie/",
    slug: "pie",
    name: "Pie",
  },
  state: "failed",
  decidedAt: 1,
  error: 'slug_conflict: Content with slug "pie" already exists',
  retrySlug: "pie-sallysbakingaddiction",
  taken: { slug: "pie", name: "Mom's Pie" },
};

function reviewOf(calls: CuratorReviewCall[]): CuratorReview {
  return {
    calls,
    pending: calls.filter((call) => call.state === "pending").length,
    live: false,
  };
}

/** The editor: records each POST's decisions, answers `answer`. */
function stubEditor(answer: CuratorReview) {
  const posted: unknown[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (_url: string, init?: RequestInit) => {
      posted.push(JSON.parse(String(init?.body)).decisions);
      return new Response(JSON.stringify(answer), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }),
  );
  return posted;
}

function panel(review: CuratorReview, onSaved = vi.fn()) {
  render(
    <ReviewPanel
      id={RUN}
      review={review}
      model="qwen3.5:9b"
      onSaved={onSaved}
    />,
  );
  return onSaved;
}

describe("a taken slug in the review panel (54a review, finding 1)", () => {
  it("says what holds it and offers “Import as …”, unticked to start", () => {
    panel(reviewOf([TAKEN, PLAIN]));
    expect(screen.getByTestId("curator-review-taken").textContent).toContain(
      `“${SLUG}” is taken by your Grandma's Ham Fritters, from asassyspoon.com: it can be imported as “${OFFER}”, or skipped.`,
    );
    const choice = screen.getByRole("checkbox", {
      name: `Import as ${OFFER}: ${TAKEN.phrase}`,
    });
    expect(choice.getAttribute("aria-checked")).toBe("false");
    /* The other held import is ticked as before. */
    expect(
      screen
        .getByRole("checkbox", { name: PLAIN.phrase })
        .getAttribute("aria-checked"),
    ).toBe("true");
    expect(screen.getByText("1 of 2 ticked")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Save 1 change" })).toBeTruthy();
  });

  it("skips it on Save when left unticked — never a plain Import of a taken slug", async () => {
    const posted = stubEditor(reviewOf([TAKEN, PLAIN]));
    panel(reviewOf([TAKEN, PLAIN]));
    fireEvent.click(screen.getByRole("button", { name: "Save 1 change" }));
    await waitFor(() => expect(posted).toHaveLength(1));
    expect(posted[0]).toEqual([
      { call: TAKEN.id, apply: false },
      { call: PLAIN.id, apply: true },
    ]);
  });

  it("sends the choice as `suffix` with the slug it showed, once ticked", async () => {
    const posted = stubEditor(reviewOf([TAKEN, PLAIN]));
    panel(reviewOf([TAKEN, PLAIN]));
    fireEvent.click(
      screen.getByRole("checkbox", {
        name: `Import as ${OFFER}: ${TAKEN.phrase}`,
      }),
    );
    expect(screen.getByTestId("curator-review-taken").textContent).toContain(
      `Ticked: imported as “${OFFER}”.`,
    );
    fireEvent.click(screen.getByRole("button", { name: "Save 2 changes" }));
    await waitFor(() => expect(posted).toHaveLength(1));
    expect(posted[0]).toEqual([
      { call: TAKEN.id, apply: true, suffix: true, slug: OFFER },
      { call: PLAIN.id, apply: true },
    ]);
  });

  it("offers a `slug_conflict` failure the retry, saying what holds the slug", async () => {
    const applied: CuratorReviewCall = {
      ...FAILED,
      state: "applied",
      error: undefined,
      retrySlug: undefined,
      appliedSlug: FAILED.retrySlug,
      renamedFrom: "pie",
      chosen: true,
    };
    const posted = stubEditor(reviewOf([applied]));
    const onSaved = panel(reviewOf([FAILED]));
    expect(screen.getByTestId("curator-review-state").textContent).toContain(
      `— “pie” is taken by your Mom's Pie; it can be saved as “${FAILED.retrySlug}”.`,
    );
    fireEvent.click(
      screen.getByRole("button", {
        name: `Import as ${FAILED.retrySlug}: ${FAILED.phrase}`,
      }),
    );
    await waitFor(() => expect(posted).toHaveLength(1));
    expect(posted[0]).toEqual([
      {
        call: FAILED.id,
        apply: true,
        retry: true,
        slug: FAILED.retrySlug,
      },
    ]);
    await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1));
    expect(screen.getByTestId("curator-review-status").textContent).toBe(
      "Saved 1.",
    );
  });

  it("says an import saved under the slug you chose was your choice (finding 4)", () => {
    panel(
      reviewOf([
        {
          ...TAKEN,
          state: "applied",
          decidedAt: 2,
          offerSlug: undefined,
          appliedSlug: OFFER,
          renamedFrom: SLUG,
          chosen: true,
        },
      ]),
    );
    expect(screen.getByTestId("curator-review-state").textContent).toBe(
      `Saved: imported as “${OFFER}”, as you chose: “${SLUG}” is your Grandma's Ham Fritters, from asassyspoon.com`,
    );
  });
});

describe("the status line after Save (55a)", () => {
  it("focuses the status line once it says what Save did, frame or no frame", async () => {
    const applied: CuratorReviewCall = {
      ...PLAIN,
      state: "applied",
      decidedAt: 2,
    };
    stubEditor(reviewOf([applied]));
    /* No animation frame ever comes (a backgrounded tab; or, as on a busy
     * runner, not before React commits): focus must not wait on one. */
    vi.stubGlobal("requestAnimationFrame", () => 0);
    const onSaved = panel(reviewOf([PLAIN]));
    const status = screen.getByTestId("curator-review-status");
    fireEvent.click(screen.getByRole("button", { name: "Save 1 change" }));
    await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(document.activeElement).toBe(status));
    expect(status.textContent).toBe("Saved 1.");
  });
});

describe("two held choices for one change in the panel (56c review 6)", () => {
  /* A follow-up run's panel lists a replace run's pair: "Replace X" and
   * "Save as a new plan", the second `alternativeTo` the first. */
  const REPLACE: CuratorReviewCall = {
    id: "call_plan_3",
    job: RUN,
    tool: "group_set_items",
    phrase: "Replace the dishes of the plan “Christmas Baking”",
    input: { group: "christmas-baking", items: [{ recipe: "pernil" }] },
    held: { name: "Christmas Baking", expectItems: ["gingerbread-cookies"] },
    state: "pending",
  };
  const AS_NEW: CuratorReviewCall = {
    id: "call_plan_4",
    job: RUN,
    tool: "group_create",
    phrase: "Make the plan “Christmas Baking (new)”",
    input: { group: { name: "Christmas Baking (new)" } },
    held: { alternativeTo: REPLACE.id },
    state: "pending",
  };

  it("ticks the first, leaves the other unticked, and says why", () => {
    panel(reviewOf([REPLACE, AS_NEW, PLAIN]));
    const box = (name: string) =>
      screen.getByRole("checkbox", { name }).getAttribute("aria-checked");
    expect(box(REPLACE.phrase)).toBe("true");
    expect(box(AS_NEW.phrase)).toBe("false");
    expect(box(PLAIN.phrase)).toBe("true");
    const notes = screen.getAllByTestId("curator-review-alternative");
    expect(notes).toHaveLength(2);
    expect(notes[1].textContent).toContain(
      `One of two choices for one change, with “${REPLACE.phrase}”: one of them is saved at most.`,
    );
    expect(notes[1].textContent).toContain(
      "Unticked: tick it to save this one instead.",
    );
    expect(screen.getByText("2 of 3 ticked")).toBeTruthy();
  });

  it("saves one of the two: ticking the other unticks the first", async () => {
    const posted = stubEditor(reviewOf([REPLACE, AS_NEW, PLAIN]));
    panel(reviewOf([REPLACE, AS_NEW, PLAIN]));
    fireEvent.click(screen.getByRole("checkbox", { name: AS_NEW.phrase }));
    expect(
      screen
        .getByRole("checkbox", { name: REPLACE.phrase })
        .getAttribute("aria-checked"),
    ).toBe("false");
    fireEvent.click(screen.getByRole("button", { name: "Save 2 changes" }));
    await waitFor(() => expect(posted).toHaveLength(1));
    expect(posted[0]).toEqual([
      { call: REPLACE.id, apply: false },
      { call: AS_NEW.id, apply: true },
      { call: PLAIN.id, apply: true },
    ]);
  });

  it("sends Replace alone when left as it starts", async () => {
    const posted = stubEditor(reviewOf([REPLACE, AS_NEW]));
    panel(reviewOf([REPLACE, AS_NEW]));
    fireEvent.click(screen.getByRole("button", { name: "Save 1 change" }));
    await waitFor(() => expect(posted).toHaveLength(1));
    expect(posted[0]).toEqual([
      { call: REPLACE.id, apply: true },
      { call: AS_NEW.id, apply: false },
    ]);
  });
});

describe("a held import's tags on its detail line (63a, F1)", () => {
  const call = (
    tags: string[] | undefined,
    fromAsk: boolean,
  ): CuratorReviewCall => ({
    ...PLAIN,
    input: {
      url: "https://example.com/apple-pie",
      ...(tags ? { tags } : {}),
    },
    held: {
      ...PLAIN.held,
      ...(fromAsk ? { tagsFromAsk: true as const } : {}),
    },
  });

  it("says the tags, and that they are the ask's own words when the plan read them", () => {
    expect(detailLine(call(["dessert", "fruit"], true))).toBe(
      "example.com · as /recipe/apple-pie · tags dessert, fruit (from your ask's words)",
    );
    /* A call that just carries tags (the open loop's) claims nothing. */
    expect(detailLine(call(["dessert"], false))).toBe(
      "example.com · as /recipe/apple-pie · tags dessert",
    );
    expect(detailLine(call(undefined, false))).toBe(
      "example.com · as /recipe/apple-pie",
    );
  });

  it("says a course read off the page, and what a page-read tag rests on (65b)", () => {
    const pageCourse: CuratorReviewCall = {
      ...call(["snack"], false),
      held: {
        ...PLAIN.held,
        tagsFromPage: ["snack"],
        tagNotes: ["snack from the page's category “Appetizer”"],
      },
    };
    expect(detailLine(pageCourse)).toBe(
      "example.com · as /recipe/apple-pie · tags snack (snack from the page's category “Appetizer”)",
    );
    const both: CuratorReviewCall = {
      ...call(["soup", "vegetarian", "quick"], true),
      held: {
        ...PLAIN.held,
        tagsFromAsk: true,
        tagNotes: [
          "vegetarian if you take the meatless choice: “4 cups chicken or vegetable broth” leaves a vegetarian choice",
          "quick: the page's 25 min",
        ],
      },
    };
    expect(detailLine(both)).toBe(
      "example.com · as /recipe/apple-pie · tags soup, vegetarian, quick (from your ask's words; vegetarian if you take the meatless choice: “4 cups chicken or vegetable broth” leaves a vegetarian choice; quick: the page's 25 min)",
    );
  });
});
