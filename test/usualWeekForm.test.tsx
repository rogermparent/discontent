// Settings › My days › Your usual week: seven lines, how each is read under
// it, and Save. And the plan card's night out and its list of nights. The
// save action is mocked: nothing reaches the settings file.

import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";

const sent = vi.hoisted(() => [] as unknown[]);
vi.mock(
  "../websites/recipe-website/editor/src/app/(editor)/(settings)/settings/my-days/myDaysActions",
  async () => {
    const { parseUsualWeek } =
      await import("../websites/recipe-website/common/util/usualWeek");
    return {
      saveUsualWeekAction: async (value: unknown) => {
        sent.push(value);
        return {
          ok: true,
          message: "Saved.",
          week: parseUsualWeek(value),
          fits: { tue: 0, fri: 1 },
        };
      },
    };
  },
);

const { UsualWeekForm } =
  await import("../websites/recipe-website/editor/src/app/(editor)/(settings)/settings/my-days/UsualWeekForm");
const { PlanDaysCard } =
  await import("../websites/recipe-website/editor/src/curator/PlanDaysCard");

const save = () => screen.getByRole("button", { name: "Save your week" });
const line = (day: string) => screen.getByRole("combobox", { name: day });

describe("Your usual week's form", () => {
  it("shows the saved week, how each line is read, and how many recipes fit", () => {
    render(
      <UsualWeekForm
        initial={{ tue: "tacos", sat: "eating out" }}
        initialFits={{ tue: 12 }}
      />,
    );
    expect(line("Tuesday")).toHaveValue("tacos");
    expect(line("Tuesday")).toHaveAccessibleDescription(
      "Read as tacos. 12 of your recipes fit.",
    );
    expect(line("Saturday")).toHaveAccessibleDescription(
      "Read as eating out, so nothing to cook.",
    );
    expect(line("Monday")).not.toHaveAccessibleDescription();
    expect(save()).toBeDisabled();
  });

  it("refuses a line it can't read, and saves the week", async () => {
    sent.length = 0;
    render(<UsualWeekForm initial={{}} initialFits={{}} />);
    fireEvent.change(line("Tuesday"), { target: { value: "something" } });
    expect(line("Tuesday")).toHaveAccessibleDescription(
      "I can't tell what dinner this is.",
    );
    fireEvent.click(save());
    expect(screen.getByTestId("usual-week-status")).toHaveTextContent(
      "Tuesday: “something” doesn't say what dinner is.",
    );
    expect(sent).toEqual([]);
    fireEvent.change(line("Tuesday"), { target: { value: "sushi" } });
    fireEvent.change(line("Friday"), { target: { value: "fish, 30 min" } });
    expect(line("Friday")).toHaveAccessibleDescription(
      "Read as fish, in 30 minutes or less.",
    );
    fireEvent.click(save());
    await waitFor(() =>
      expect(screen.getByTestId("usual-week-status")).toHaveTextContent(
        "Saved.",
      ),
    );
    expect(sent).toEqual([
      expect.objectContaining({ tue: "sushi", fri: "fish, 30 min", mon: "" }),
    ]);
    expect(line("Tuesday")).toHaveAccessibleDescription(
      "Read as sushi. None of your recipes fits it yet.",
    );
    expect(line("Friday")).toHaveAccessibleDescription(
      "Read as fish, in 30 minutes or less. 1 of your recipes fits.",
    );
    expect(save()).toBeDisabled();
  });
});

describe("the plan card", () => {
  it("shows a night out, no mark on its day's target, and each night", () => {
    render(
      <PlanDaysCard
        days={{
          start: "2026-12-11",
          people: 2,
          slots: ["dinner"],
          days: [
            {
              day: 1,
              date: "2026-12-11",
              weekday: "Fri",
              meals: [
                {
                  meal: "dinner",
                  dishes: [
                    { slug: "cod", name: "Baked Cod", portions: 2, cook: "c1" },
                  ],
                },
              ],
              totals: { kcal: 700 },
              meets: { t: true },
            },
            {
              day: 2,
              date: "2026-12-12",
              weekday: "Sat",
              meals: [],
              totals: {},
              meets: {},
              out: ["dinner"],
            },
          ],
          cooks: [
            {
              id: "c1",
              slug: "cod",
              name: "Baked Cod",
              day: 1,
              meal: "dinner",
              portions: 2,
            },
          ],
          wishes: [],
          targets: [
            {
              id: "t",
              text: "about 700",
              nutrient: "kcal",
              min: 600,
              per: "day",
            },
          ],
          shortfalls: [],
          assumed: [],
          usual: [
            {
              day: 1,
              meal: "dinner",
              weekday: "Fri",
              text: "fish",
              how: "met",
              dish: "Baked Cod",
            },
            {
              day: 2,
              meal: "dinner",
              weekday: "Sat",
              text: "eating out",
              how: "out",
            },
          ],
        }}
      />,
    );
    expect(screen.getByTestId("curator-plan-out")).toHaveTextContent(
      "Eating out",
    );
    expect(screen.getAllByTestId("curator-plan-meets")).toHaveLength(1);
    expect(screen.getByTestId("curator-plan-usual")).toHaveTextContent(
      "Fri, fish: Baked Cod.",
    );
    expect(screen.getByTestId("curator-plan-usual")).toHaveTextContent(
      "Sat, eating out: nothing to cook.",
    );
  });
});
