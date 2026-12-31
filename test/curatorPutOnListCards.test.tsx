import { afterEach, describe, expect, it, vi } from "vitest";
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";

/*
 * R13 on the cards: a saved plan's "Put it on my shopping list", gone once it
 * is on one; an add that waits for its plan; and a list's Before and After
 * with its two choices, sent as one review.
 */

vi.mock("next/link", () => ({
  default: ({ href, children }: { href: string; children: unknown }) => (
    <a href={href}>{children as never}</a>
  ),
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push() {}, replace() {}, refresh() {} }),
}));

const { ResultCards, saveAllCalls, withPlansOf } =
  await import("../websites/recipe-website/editor/src/curator/ResultCards");
const { NOTHING_KNOWN } =
  await import("../websites/recipe-website/editor/src/curator/links");
const { listDiff, listDiffWords } =
  await import("../websites/recipe-website/editor/controller/agent/intents/listDiff");
type CuratorReview =
  import("../websites/recipe-website/editor/controller/agent/review").CuratorReview;
type Call = CuratorReview["calls"][number];
type Props = Parameters<typeof ResultCards>[0];

afterEach(() => vi.unstubAllGlobals());

const JOB = "01JD51DCARDS000000000000002";

const call = (id: string, tool: string, more: Partial<Call> = {}): Call =>
  ({
    id,
    job: JOB,
    tool,
    phrase: tool,
    input: {},
    held: {},
    state: "pending",
    ...more,
  }) as unknown as Call;

const reviewOf = (...calls: Call[]) =>
  ({
    calls,
    pending: calls.filter((each) => each.state === "pending").length,
    live: false,
  }) as CuratorReview;

function show(outcome: unknown, review: CuratorReview, more = {}) {
  const onReviewed = vi.fn();
  const view = render(
    <ResultCards
      id={JOB}
      outcome={outcome as Props["outcome"]}
      headsUps={[]}
      review={review}
      cardReview={{ onReviewed }}
      held="held"
      model="qwen3.5:9b"
      live={false}
      known={NOTHING_KNOWN}
      {...more}
    />,
  );
  return { onReviewed, ...view };
}

const PLAN = {
  kind: "plan",
  proposed: true,
  name: "Sunday dinner",
  slug: "sunday-dinner",
  tags: [],
  items: [{ slug: "pernil", label: "Main" }],
  unresolved: [],
  ambiguous: [],
  empty: [],
  notes: [],
};
const create = (more: Partial<Call> = {}) =>
  call("call_plan_1", "group_create", {
    input: { group: { slug: "sunday-dinner", name: "Sunday dinner" } },
    held: { slug: "sunday-dinner", name: "Sunday dinner" },
    ...more,
  } as Partial<Call>);
const SAVED = create({
  state: "applied",
  savedAs: { slug: "sunday-dinner-2", name: "Sunday dinner, again" },
} as Partial<Call>);

describe("a saved plan goes on the shopping list with one tap", () => {
  it("offers it once the plan is saved, under the slug it was saved as", async () => {
    const add = vi.fn(async () => ({ added: [], items: [], changed: true }));
    const waiting = show(PLAN, reviewOf(create()), { shopping: { add } });
    expect(screen.queryByTestId("add-plan-to-list")).toBeNull();
    waiting.unmount();

    show(PLAN, reviewOf(SAVED), { shopping: { add } });
    fireEvent.click(
      screen.getByRole("button", {
        name: /Put it on my shopping list: Sunday dinner, again/,
      }),
    );
    await waitFor(() => expect(add).toHaveBeenCalledTimes(1));
    expect(add.mock.calls[0]).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ group: "sunday-dinner-2" }),
      ]),
    );
    /* A second add would put every line on twice. */
    await waitFor(() =>
      expect(
        screen.queryByRole("button", { name: /Put it on my shopping list/ }),
      ).toBeNull(),
    );
  });

  it("says a plan already on a list is, and offers nothing beside a held add", () => {
    const add = vi.fn();
    const listed = show(PLAN, reviewOf(SAVED), {
      shopping: { add, plans: { "sunday-dinner-2": "Main list" } },
    });
    expect(screen.getByTestId("plan-on-list").textContent).toMatch(
      /on your shopping list/,
    );
    expect(screen.queryByTestId("add-plan-to-list")).toBeNull();
    listed.unmount();

    const waits = call("call_plan_2", "shopping_add", {
      input: { group: "sunday-dinner" },
      held: { afterPlan: { call: "call_plan_1" } },
    } as Partial<Call>);
    expect(
      withPlansOf({ add }, reviewOf(SAVED, waits))?.plans?.["sunday-dinner-2"],
    ).toBeNull();
    show(PLAN, reviewOf(SAVED, waits), { shopping: { add } });
    expect(screen.queryByTestId("add-plan-to-list")).toBeNull();
    expect(screen.queryByTestId("plan-on-list")).toBeNull();
  });
});

describe("an add that waits for its plan", () => {
  const change = {
    tool: "shopping_add",
    words: "Add Sunday dinner to the shopping list",
    items: ["Sunday dinner"],
    proposed: true,
    call: "call_plan_2",
  };
  const outcome = { kind: "shopping", changes: [change], notes: [] };
  const add = (more = {}) =>
    call("call_plan_2", "shopping_add", {
      input: { group: "sunday-dinner" },
      held: { afterPlan: { call: "call_plan_1" } },
      ...more,
    } as Partial<Call>);

  it("says which plan to save first, and Save all leaves it", () => {
    const waiting = add({
      waitsFor: { call: "call_plan_1", name: "Sunday dinner" },
    });
    const review = reviewOf(create(), waiting);
    show(outcome, review);
    expect(screen.getByTestId("curator-waits").textContent).toMatch(
      /Save the plan “Sunday dinner” first/,
    );
    expect(saveAllCalls(outcome.changes as never, review, undefined)).toEqual(
      [],
    );
  });

  it("can be saved once the plan is", () => {
    show(outcome, reviewOf(SAVED, add()));
    expect(screen.queryByTestId("curator-waits")).toBeNull();
  });
});

describe("a shopping list's Before and After", () => {
  const row = (key: string, text: string, checked = false) => ({
    key,
    text,
    ...(checked ? { checked } : {}),
  });
  const replacesList = {
    id: "main",
    name: "Shopping list",
    before: [
      row("milk", "Milk"),
      row("garlic", "Garlic (2 cloves)", true),
      row("salt", "Salt"),
    ],
    after: [
      row("garlic", "Garlic (6 cloves)"),
      row("salt", "Salt"),
      row("pork shoulder", "Pork shoulder (4 lb)"),
    ],
    from: ["Pernil"],
    newName: "Pernil",
    call: "call_plan_1",
    createCall: "call_plan_2",
  };
  const outcome = { kind: "shopping", changes: [], notes: [], replacesList };
  const both = (set: Partial<Call> = {}, made: Partial<Call> = {}) =>
    reviewOf(
      call("call_plan_1", "shopping_replace", set),
      call("call_plan_2", "shopping_list_new", made),
    );

  it("marks each row, in words", () => {
    show(outcome, both());
    const marks = (id: string) =>
      within(screen.getByTestId(id))
        .getAllByRole("listitem")
        .map((each) => each.getAttribute("data-change"));
    expect(marks("curator-replace-list-before").sort()).toEqual(
      ["amount", "dropped", "kept"].sort(),
    );
    expect(marks("curator-replace-list-after").sort()).toEqual(
      ["added", "amount", "kept"].sort(),
    );
    expect(
      listDiffWords(listDiff(replacesList.before, replacesList.after)),
    ).toMatch(/1/);
  });

  it("sends one choice and skips the other, in one review", async () => {
    const posts: { decisions: unknown }[] = [];
    const answer = both({ state: "applied" }, { state: "discarded" });
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init?: RequestInit) => {
        posts.push(JSON.parse(String(init?.body)));
        return Response.json(answer);
      }),
    );
    const { onReviewed } = show(outcome, both());
    fireEvent.click(
      screen.getByRole("button", { name: "Replace Shopping list" }),
    );
    await waitFor(() => expect(onReviewed).toHaveBeenCalledWith(answer));
    expect(posts[0].decisions).toEqual([
      { call: "call_plan_1", apply: true },
      { call: "call_plan_2", apply: false },
    ]);
  });

  it("says what was done, and why a changed list was left alone", () => {
    const done = show(
      outcome,
      both({ state: "applied" }, { state: "discarded" }),
    );
    expect(
      screen.getByTestId("curator-replace-list-state").textContent,
    ).toMatch(/^Replaced\./);
    done.unmount();
    show(
      outcome,
      both({ state: "failed", error: "The list changed since." } as never, {
        state: "discarded",
      }),
    );
    expect(
      screen.getByTestId("curator-replace-list-state").textContent,
    ).toMatch(/Not saved\. The list changed since\./);
    expect(screen.queryByRole("button", { name: /Replace/ })).toBeNull();
  });
});
