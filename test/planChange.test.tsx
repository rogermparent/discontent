// @vitest-environment jsdom
//
// "Change of plan" and "Chop once" on the plan page (docs/plan-changes.md).

import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ChopOncePanel } from "recipe-website-common/components/GroupDetailPage/ChopOnce";
import { usePlanChanges } from "recipe-website-common/components/GroupDetailPage/planChange";
import {
  ChangeAnswer,
  ChangeButton,
  PlanChangeDialog,
} from "recipe-website-common/components/GroupDetailPage/PlanChange";
import type {
  PlanCooked,
  PlanEditor,
} from "recipe-website-common/components/GroupDetailPage/types";
import type { GroupItem } from "recipe-website-common/controller/types";
import {
  planItemsKey,
  type PlanPageData,
} from "recipe-website-common/util/planPage";

const refresh = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));

/* Sunday 6 December 2026. */
const SUNDAY = Date.UTC(2026, 11, 6);
const dinner = (recipe: string, day: number, rest: Partial<GroupItem> = {}) =>
  ({
    recipe,
    day,
    meal: "dinner",
    label: `${["Sun", "Mon", "Tue", "Wed"][day - 1]} · Dinner`,
    ...rest,
  }) as GroupItem;
const WEEK = [
  dinner("chili", 1, { cook: "c1", portions: 4 }),
  dinner("tacos", 2),
  dinner("soup", 4),
];

const plan = (items: GroupItem[], over: Partial<PlanPageData> = {}) =>
  ({
    slug: "week",
    name: "Week",
    kind: "meal-plan",
    date: SUNDAY,
    rows: items.map((item) => ({
      item,
      recipe: {
        slug: item.recipe,
        name: item.recipe!.charAt(0).toUpperCase() + item.recipe!.slice(1),
      },
    })),
    ...over,
  }) as PlanPageData;

type Change = NonNullable<PlanEditor["changeItems"]>;
const changeItems = vi.fn<Change>(async () => ({ ok: true }));

function Page({
  data,
  editor,
  cooked,
  day = "2026-12-06",
}: {
  data: PlanPageData;
  editor?: Partial<PlanEditor>;
  cooked?: PlanCooked;
  day?: string;
}) {
  const full = editor as PlanEditor | undefined;
  const changes = usePlanChanges(data, full, cooked, day);
  return (
    <>
      {data.rows.map((row, index) => (
        <ChangeButton key={index} row={row} changes={changes} />
      ))}
      {changes && !changes.open && <ChangeAnswer changes={changes} page />}
      {changes && <PlanChangeDialog changes={changes} />}
    </>
  );
}

const open = (name: string) =>
  fireEvent.click(
    screen.getByRole("button", { name: `Change of plan for ${name}` }),
  );
const choose = (name: RegExp) =>
  act(async () => {
    fireEvent.click(
      within(screen.getByTestId("plan-change")).getByRole("button", { name }),
    );
  });
const rows = (call: number) =>
  changeItems.mock.calls[call][0].map(({ recipe, day }) => `${day} ${recipe}`);

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: Date.UTC(2026, 11, 6, 17) });
  window.localStorage.clear();
  changeItems.mockClear();
  refresh.mockClear();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("Change of plan", () => {
  it("moves today's dinner to tomorrow, says what moved along, and undoes it", async () => {
    render(<Page data={plan(WEEK)} editor={{ changeItems }} />);
    open("Chili");
    const text = "Monday is Chili now. Tuesday is Tacos now.";
    /* Said before it is done. */
    expect(
      screen.getByRole("button", { name: /Tomorrow instead/ }),
    ).toHaveTextContent(text);
    await choose(/Tomorrow instead/);
    expect(rows(0)).toEqual(["2 chili", "3 tacos", "4 soup"]);
    expect(changeItems.mock.calls[0][1]).toBe(planItemsKey(WEEK));
    expect(screen.getByTestId("plan-change-said")).toHaveTextContent(text);
    expect(refresh).toHaveBeenCalled();

    await choose(/^Undo$/);
    expect(changeItems.mock.calls[1][0]).toEqual(WEEK);
    expect(changeItems.mock.calls[1][1]).toBe(
      planItemsKey(changeItems.mock.calls[0][0]),
    );
    expect(screen.getByTestId("plan-change-said")).toHaveTextContent(
      "The plan is as it was.",
    );
  });

  it("names the day when the dish is not today's", () => {
    render(<Page data={plan(WEEK)} editor={{ changeItems }} />);
    open("Soup");
    expect(
      screen.getByRole("button", { name: /Move to Thursday/ }),
    ).toBeEnabled();
    expect(screen.queryByText(/Tomorrow instead/)).toBeNull();
  });

  it("swaps two days, and offers the free one", async () => {
    render(<Page data={plan(WEEK)} editor={{ changeItems }} />);
    open("Chili");
    await choose(/Wednesday: Soup/);
    expect(rows(0)).toEqual(["1 soup", "2 tacos", "4 chili"]);
  });

  it("asks what becomes of the leftovers when their cook is skipped", async () => {
    const items = [
      WEEK[0],
      dinner("chili", 3, { from: "c1", portions: 4 }),
      dinner("soup", 4),
    ];
    render(<Page data={plan(items)} editor={{ changeItems }} />);
    fireEvent.click(
      screen.getAllByRole("button", { name: "Change of plan for Chili" })[0],
    );
    expect(
      screen.getByRole("button", { name: /Skip it and its leftovers/ }),
    ).toBeEnabled();
    await choose(/Skip it, and cook it on Tuesday/);
    expect(changeItems.mock.calls[0][0][0]).toMatchObject({
      recipe: "chili",
      day: 3,
      cook: "c1",
    });
  });

  it("offers three of the cook's recipes, scaled for the same people", async () => {
    const readInstead = vi.fn<NonNullable<PlanEditor["readInstead"]>>(
      async (_row, _base, leaveOut) => ({
        picks:
          leaveOut.length > 0
            ? []
            : [
                {
                  slug: "stew",
                  name: "Stew",
                  minutes: 40,
                  yields: { servings: 2 },
                },
              ],
      }),
    );
    render(
      <Page
        data={plan(WEEK)}
        editor={
          {
            changeItems,
            readInstead,
            shopping: { lines: 3, rows: 3, ticked: 0 },
          } as Partial<PlanEditor>
        }
      />,
    );
    open("Chili");
    await choose(/Suggest three/);
    expect(readInstead).toHaveBeenCalledWith(0, planItemsKey(WEEK), []);
    await choose(/^Stew/);
    expect(changeItems.mock.calls[0][0][0]).toMatchObject({
      recipe: "stew",
      day: 1,
      scale: "2",
    });
    const dialog = screen.getByTestId("plan-change");
    expect(dialog).toHaveTextContent("Stew instead of Chili.");
    expect(dialog).toHaveTextContent(
      "Your shopping list still has what it had.",
    );
  });

  it("keeps a second batch's tick on it when the first is skipped", async () => {
    const items = [
      dinner("tacos", 1, { label: "Sun" }),
      dinner("tacos", 2, { label: "Mon" }),
    ];
    const cooked = {
      before: {},
      ticks: { week: [{ recipe: "tacos", row: "recipe:tacos#1" }] },
      tick: vi.fn(),
      untick: vi.fn(),
    } as unknown as PlanCooked;
    render(
      <Page data={plan(items)} editor={{ changeItems }} cooked={cooked} />,
    );
    /* The one that is made has nothing to change. */
    open("Tacos");
    await choose(/^Skip it/);
    expect(changeItems.mock.calls[0][2]).toEqual([
      ["recipe:tacos#1", "recipe:tacos"],
    ]);
  });

  it("says why a change wasn't made, and leaves the choices", async () => {
    changeItems.mockResolvedValueOnce({ error: "The plan changed." });
    render(<Page data={plan(WEEK)} editor={{ changeItems }} />);
    open("Chili");
    await choose(/Tomorrow instead/);
    expect(screen.getByRole("alert")).toHaveTextContent("The plan changed.");
    expect(
      screen.getByRole("button", { name: /Tomorrow instead/ }),
    ).toBeEnabled();
    expect(refresh).not.toHaveBeenCalled();
  });

  it("is the signed-in cook's, on a meal plan", () => {
    const { rerender } = render(<Page data={plan(WEEK)} />);
    expect(screen.queryAllByTestId("plan-change-open")).toHaveLength(0);
    rerender(
      <Page
        data={plan(WEEK, { kind: "collection" } as Partial<PlanPageData>)}
        editor={{ changeItems }}
      />,
    );
    expect(screen.queryAllByTestId("plan-change-open")).toHaveLength(0);
  });
});

describe("Chop once", () => {
  it("keeps a tick on the device", () => {
    const jobs = [
      {
        key: "chop|onion|x",
        title: "Chop 4 onions",
        shares: "1 for Monday, 3 for Wednesday",
        dayName: "Monday",
        keeps: "Keeps 5 days in the fridge",
        source: { name: "Maricopa", href: "https://example.com/" },
      },
    ];
    const { unmount } = render(<ChopOncePanel slug="week" jobs={jobs} />);
    fireEvent.click(
      screen.getByRole("checkbox", { name: "Chop 4 onions on Monday" }),
    );
    unmount();
    render(<ChopOncePanel slug="week" jobs={jobs} />);
    expect(screen.getByRole("checkbox")).toBeChecked();
    expect(screen.getByRole("link", { name: "Maricopa" })).toBeVisible();
  });
});
