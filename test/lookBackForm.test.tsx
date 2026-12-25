// 72b: "How did it go?" on a plan's page. The action is stood in for;
// `planLookBackWrites.test.ts` runs the real one.

import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";

const savePlanLookBack = vi.hoisted(() => vi.fn());
vi.mock("recipe-editor/controller/actions/cooked", () => ({
  savePlanLookBack,
}));

import {
  LookBack,
  type LookBackProps,
} from "../websites/recipe-website/editor/src/lookBack/LookBack";
import { HomeLookBack } from "recipe-website-common/components/Homepage/HomeLookBack";
import { HomeDayProvider } from "recipe-website-common/components/Homepage/HomeDay";
import { appState } from "recipe-website-common/state/appState";
import { lookBackDraft } from "recipe-website-common/state/kinds";
import { localDay } from "recipe-website-common/util/cookedEntry";

const shift = (days: number) => {
  const day = new Date();
  day.setDate(day.getDate() + days);
  return localDay(day);
};
const props = (over: Partial<LookBackProps> = {}): LookBackProps => ({
  slug: "christmas",
  rows: [
    { row: "recipe:roast", name: "Prime Rib", logged: true },
    { row: "recipe:potatoes", name: "Mashed Potatoes", logged: false },
    { row: "recipe:beans", name: "Green Bean Casserole", logged: false },
  ],
  answers: {},
  holiday: true,
  over: shift(-1),
  opened: false,
  serverDay: localDay(),
  ...over,
});
const dish = (name: string) =>
  within(screen.getByRole("group", { name }).closest("li")!);
const press = (name: string, answer: string) =>
  fireEvent.click(dish(name).getByRole("button", { name: answer }));

beforeEach(() => {
  savePlanLookBack.mockReset().mockResolvedValue({ ok: true });
  appState().set(lookBackDraft, "christmas", undefined);
});

describe("the questions", () => {
  it("sends each dish's answer, with what was asked of it", async () => {
    render(<LookBack {...props()} />);
    const save = screen.getByRole("button", { name: "Save for next year" });
    expect(save).toBeDisabled();
    /* A dish not answered asks for nothing more. */
    expect(screen.queryByRole("textbox")).toBeNull();

    press("Prime Rib", "Again");
    fireEvent.change(screen.getByLabelText("Note for next time: Prime Rib"), {
      target: { value: "40 minutes longer" },
    });
    press("Mashed Potatoes", "Change");
    press("Mashed Potatoes", "Too much");
    expect(screen.getByText("Next time starts at half as much.")).toBeVisible();
    press("Green Bean Casserole", "Skip");
    expect(
      screen.getByText("One dish goes in your Made it log too."),
    ).toBeVisible();

    fireEvent.click(save);
    await waitFor(() => expect(savePlanLookBack).toHaveBeenCalledOnce());
    expect(savePlanLookBack).toHaveBeenCalledWith("christmas", localDay(), [
      {
        row: "recipe:roast",
        answer: "again",
        note: "40 minutes longer",
        was: {},
      },
      {
        row: "recipe:potatoes",
        answer: "change",
        amount: "less",
        note: "",
        was: {},
      },
      { row: "recipe:beans", answer: "skip", was: {} },
    ]);
    await waitFor(() =>
      expect(appState().get(lookBackDraft, "christmas")).toBeUndefined(),
    );
  });

  it("keeps the answers through a reload, and when the save fails", async () => {
    savePlanLookBack.mockRejectedValue(new Error("offline"));
    const { unmount } = render(<LookBack {...props()} />);
    press("Prime Rib", "Skip");
    unmount();
    render(<LookBack {...props()} />);
    const skip = () => dish("Prime Rib").getByRole("button", { name: "Skip" });
    expect(skip()).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(screen.getByRole("button", { name: "Save for next year" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Your answers are kept here",
    );
    expect(skip()).toHaveAttribute("aria-pressed", "true");
  });

  it("says what each dish was opened on, however old its draft", async () => {
    const opened = props({
      answers: { "recipe:roast": { answer: "again", note: "Hotter" } },
      opened: true,
    });
    const { unmount } = render(<LookBack {...opened} />);
    press("Prime Rib", "Change");
    unmount();
    /* Reloaded once another phone has saved. */
    const newer = { answer: "again" as const, note: "Hotter, and longer" };
    render(
      <LookBack
        {...opened}
        answers={{ "recipe:roast": newer, "recipe:beans": newer }}
      />,
    );
    press("Prime Rib", "Too much");
    fireEvent.click(screen.getByRole("button", { name: "Save for next year" }));
    await waitFor(() => expect(savePlanLookBack).toHaveBeenCalledOnce());
    expect(savePlanLookBack.mock.calls[0][2]).toEqual([
      {
        row: "recipe:roast",
        answer: "change",
        amount: "less",
        note: "Hotter",
        was: { answer: "again", note: "Hotter" },
      },
      { row: "recipe:beans", ...newer, was: newer },
    ]);
  });

  it("shows what was saved and the log's note, and says what comes next", () => {
    render(
      <LookBack
        {...props({
          answers: {
            "recipe:roast": { answer: "again", note: "Hotter" },
          },
          saved: {
            line: "2 dishes, no Green Bean Casserole",
            href: "/group/new?from=christmas&year=2027",
            label: "Start a 2027 plan",
          },
        })}
      />,
    );
    expect(
      screen.getByText("2 dishes, no Green Bean Casserole."),
    ).toBeVisible();
    expect(
      screen.getByRole("link", { name: "Start a 2027 plan" }),
    ).toHaveAttribute("href", "/group/new?from=christmas&year=2027");
    fireEvent.click(screen.getByRole("button", { name: "Change the answers" }));
    expect(screen.getByLabelText("Note for next time: Prime Rib")).toHaveValue(
      "Hotter",
    );
  });
});

describe("when it asks", () => {
  it("not on the day, not a month on, and not once put off", () => {
    const shown = () => screen.queryByTestId("look-back");
    const { rerender } = render(<LookBack {...props({ over: shift(0) })} />);
    expect(shown()).toBeNull();
    rerender(<LookBack {...props({ over: shift(-31) })} />);
    expect(shown()).toBeNull();
    rerender(<LookBack {...props({ over: undefined })} />);
    expect(shown()).toBeNull();
    rerender(<LookBack {...props()} />);
    fireEvent.click(screen.getByRole("button", { name: "Not now" }));
    expect(shown()).toBeNull();
    /* The More menu still opens it. */
    rerender(<LookBack {...props({ opened: true })} key="opened" />);
    expect(shown()).not.toBeNull();
  });

  it("only offers to for a plan of an ordinary week", () => {
    render(<LookBack {...props({ holiday: false })} />);
    expect(screen.queryByRole("group", { name: "Prime Rib" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Say how it went" }));
    expect(
      screen.getByRole("button", { name: "Save for next time" }),
    ).toBeVisible();
  });
});

describe("the homepage", () => {
  const home = (over: string) => (
    <HomeDayProvider
      serverDay={localDay()}
      feasts={[]}
      planViews={{}}
      plans={[]}
      featured={[]}
      featuredLimit={6}
      fresh={[]}
      freshLimit={6}
      thumbs={{}}
      cards={{}}
      names={{}}
    >
      <HomeLookBack
        plans={[{ slug: "christmas", name: "Christmas 2026", over }]}
      />
    </HomeDayProvider>
  );
  it("asks for two weeks, unless it was put off", () => {
    const { rerender } = render(home(shift(-1)));
    expect(
      screen.getByRole("link", { name: /How did Christmas 2026 go\?/ }),
    ).toHaveAttribute("href", "/group/christmas?look-back=1");
    rerender(home(shift(-15)));
    expect(screen.queryByRole("link")).toBeNull();
    appState().set(lookBackDraft, "christmas", { later: true });
    rerender(home(shift(-1)));
    expect(screen.queryByRole("link")).toBeNull();
  });
});
