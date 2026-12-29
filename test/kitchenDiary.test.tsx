// 72c: the kitchen diary's months, and its page. The actions are stood in for;
// `cookedPhotos.test.ts` runs the real ones.

import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";

const actions = vi.hoisted(() => ({
  logCooked: vi.fn(),
  changeCooked: vi.fn(),
  forgetCooked: vi.fn(),
}));
vi.mock("recipe-editor/controller/actions/cooked", () => actions);

import { KitchenDiary } from "../websites/recipe-website/editor/src/cooked/KitchenDiary";
import {
  kitchenDiary,
  type CookedEntry,
} from "recipe-website-common/util/cookedEntry";

const PHOTO = "01m9x7c4e8r2v6t0q3w5y7a9bc.webp";
/* Newest first, as the log is read. */
const LOG: CookedEntry[] = [
  {
    id: "d",
    recipe: "rib",
    name: "Prime Rib",
    date: "2025-12-25",
    note: "Take it out at 120°F",
    photo: PHOTO,
  },
  { id: "c", recipe: "soup", name: "Tomato Soup", date: "2025-12-21" },
  { id: "b", recipe: "rib", name: "Prime Rib", date: "2025-10-02" },
  { id: "a", recipe: "rib", name: "Prime Rib", date: "2024-12-25" },
];

const show = (log: CookedEntry[], asked?: string) => {
  const { months, month, entries } = kitchenDiary(log, asked);
  return render(
    <KitchenDiary
      months={months}
      month={month}
      year="2025"
      entries={entries.map((entry) => ({
        ...entry,
        picture: null,
        open: entry.recipe !== "soup",
      }))}
    />,
  );
};
const rows = () => screen.getAllByTestId("diary-entry");

beforeEach(() => {
  for (const action of Object.values(actions)) {
    action.mockReset().mockResolvedValue({ ok: true });
  }
  URL.createObjectURL = () => "blob:picked";
});

describe("kitchenDiary", () => {
  it("cuts the log into months, counting each dish's times so far", () => {
    const { months, month, entries } = kitchenDiary(LOG);
    expect(months).toEqual([
      { month: "2025-12", count: 2 },
      { month: "2025-10", count: 1 },
      { month: "2024-12", count: 1 },
    ]);
    expect(month).toBe("2025-12");
    expect(entries.map(({ id, times }) => [id, times])).toEqual([
      ["d", 3],
      ["c", 1],
    ]);
    expect(kitchenDiary(LOG, "2025-10").entries).toMatchObject([
      { id: "b", times: 2 },
    ]);
    /* A month with nothing in it, or nonsense, is the newest. */
    expect(kitchenDiary(LOG, "2025-11").month).toBe("2025-12");
    expect(kitchenDiary([])).toEqual({ months: [], entries: [] });
  });
});

describe("the page", () => {
  it("shows a month: its photos, and each dish with its day and note", () => {
    show(LOG);
    expect(screen.getByTestId("diary-count")).toHaveTextContent(
      "2 dishes cooked in December",
    );
    const photos = within(screen.getByTestId("diary-photos"));
    expect(
      photos.getByRole("button", {
        name: "Your photo of Prime Rib, Thu, Dec 25",
      }),
    ).toBeVisible();
    const [rib, soup] = rows();
    expect(rib).toHaveTextContent("Thu, Dec 25 · made 3 times");
    expect(rib).toHaveTextContent("Take it out at 120°F");
    expect(within(rib).getByRole("link")).toHaveAttribute(
      "href",
      "/recipe/rib",
    );
    /* A recipe deleted since is a name, not a dead link. */
    expect(soup).toHaveTextContent("first time");
    expect(within(soup).queryByRole("link")).toBeNull();
    /* The month before, and none after. */
    const months = within(screen.getByRole("navigation", { name: "Months" }));
    expect(months.getAllByRole("link")).toHaveLength(1);
    expect(months.getByRole("link", { name: "October" })).toHaveAttribute(
      "href",
      "/made?month=2025-10",
    );
  });

  it("opens the whole photo", () => {
    show(LOG);
    fireEvent.click(screen.getAllByTestId("cooked-photo")[0]);
    expect(within(screen.getByRole("dialog")).getByRole("img")).toHaveAttribute(
      "src",
      `/made/photo/${PHOTO}`,
    );
  });

  it("sends a new photo, and takes one off", async () => {
    show(LOG);
    fireEvent.click(
      screen.getByRole("button", { name: "Edit Tomato Soup, Sun, Dec 21" }),
    );
    const file = new File(["x"], "IMG_1.jpg", { type: "image/jpeg" });
    fireEvent.change(screen.getByLabelText("Add a photo"), {
      target: { files: [file] },
    });
    expect(screen.getByAltText("The photo for this entry")).toHaveAttribute(
      "src",
      "blob:picked",
    );
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(actions.changeCooked).toHaveBeenCalledOnce());
    const sent = actions.changeCooked.mock.calls[0];
    expect(sent.slice(0, 3)).toEqual([
      "soup",
      "c",
      { date: "2025-12-21", note: "" },
    ]);
    expect((sent[3] as FormData).get("photo")).toBeInstanceOf(File);
    await waitFor(() => expect(screen.queryByRole("form")).toBeNull());

    fireEvent.click(
      await screen.findByRole("button", {
        name: "Edit Prime Rib, Thu, Dec 25",
      }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Take it off" }));
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() =>
      expect(actions.changeCooked).toHaveBeenLastCalledWith(
        "rib",
        "d",
        { date: "2025-12-25", note: "Take it out at 120°F" },
        null,
      ),
    );
  });

  it("says how to begin when nothing is logged", () => {
    show([]);
    expect(screen.getByText(/^Nothing yet\./)).toBeVisible();
  });
});
