import { cleanup, render, screen, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  ComparePage,
  type CompareRead,
} from "../websites/recipe-website/common/components/ComparePage";
import {
  compareSide,
  compareTables,
} from "../websites/recipe-website/common/util/compareSide";
import type { Recipe } from "../websites/recipe-website/common/controller/types";

const push = vi.fn();
let search = "";
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push }),
  useSearchParams: () => new URLSearchParams(search),
}));

const BOOK = [
  { slug: "pie", name: "Pumpkin Pie", tags: [] },
  { slug: "creamy-pie", name: "Creamy Pumpkin Pie", tags: [] },
  { slug: "soup", name: "Onion Soup", tags: [] },
];
const client = new QueryClient();
client.setQueryData(["recipes"], BOOK);
const inClient = (page: ReactNode) => (
  <QueryClientProvider client={client}>{page}</QueryClientProvider>
);

const tables = compareTables([], { entries: [] });
const read = (slug: string, name: string, cream: string, extra = "") =>
  compareSide(
    slug,
    {
      name,
      date: 1,
      recipeYield: "8 servings",
      ingredients: ["3 eggs", `${cream} heavy cream`, extra]
        .filter(Boolean)
        .map((ingredient) => ({ ingredient })),
    } as Recipe,
    tables,
  );
const READ: CompareRead = {
  pie: read("pie", "Pumpkin Pie", "1 cup"),
  "creamy-pie": read(
    "creamy-pie",
    "Creamy Pumpkin Pie",
    "2 cups",
    "1/4 cup maple syrup",
  ),
  gone: null,
};
const show = (at: string, props = {}) => {
  search = at;
  return render(inClient(<ComparePage read={READ} {...props} />));
};
const row = (key: string) =>
  screen
    .getAllByTestId("compare-row")
    .find((each) => each.dataset.ingredient === key)!;

beforeEach(() => push.mockClear());
afterEach(cleanup);

describe("/compare", () => {
  it("starts by finding a recipe, then offers the ones like it", async () => {
    show("");
    expect(screen.queryByRole("table")).toBeNull();
    await userEvent.type(screen.getByLabelText("Find a recipe"), "onion");
    await userEvent.click(
      screen.getByRole("button", { name: "Add Onion Soup" }),
    );
    expect(push).toHaveBeenCalledWith("/compare?r=soup", { scroll: false });
    cleanup();

    show("r=pie");
    expect(screen.queryByRole("table")).toBeNull();
    expect(screen.getByText("Others like it:")).toBeInTheDocument();
    await userEvent.click(
      screen.getByRole("button", { name: "Add Creamy Pumpkin Pie" }),
    );
    expect(push).toHaveBeenLastCalledWith("/compare?r=pie,creamy-pie", {
      scroll: false,
    });
  });

  it("lines two up and says what differs", async () => {
    show("r=pie,creamy-pie");
    expect(screen.getByTestId("compare-summary")).toHaveTextContent(
      "Creamy Pumpkin Pie: Twice the heavy cream. Adds maple syrup.",
    );
    const cream = within(row("heavy cream")).getAllByRole("cell");
    expect(cream.map((cell) => cell.textContent)).toEqual([
      "1 cup",
      "2 cupstwice as much",
    ]);
    expect(within(row("maple syrup")).getByText("none")).toBeInTheDocument();
    expect(row("egg")).toBeInTheDocument();
    await userEvent.click(screen.getByLabelText("Only what differs"));
    expect(row("egg")).toBeUndefined();
    expect(row("heavy cream")).toBeInTheDocument();
  });

  it("offers the owner a fold, for two and no more", () => {
    show("r=pie,creamy-pie");
    expect(screen.queryByTestId("compare-twins")).toBeNull();
    cleanup();

    show("r=pie,creamy-pie", { canFold: true });
    expect(screen.getByRole("link", { name: "Same recipe?" })).toHaveAttribute(
      "href",
      "/duplicates?keep=pie&fold=creamy-pie",
    );
    cleanup();

    const three = { ...READ, soup: read("soup", "Onion Soup", "1 cup") };
    show("r=pie,creamy-pie,soup", { canFold: true, read: three });
    expect(screen.getAllByTestId("compare-summary")).toHaveLength(2);
    expect(screen.queryByTestId("compare-twins")).toBeNull();
  });

  it("changes the order, and takes one out", async () => {
    show("r=pie,creamy-pie");
    await userEvent.click(
      screen.getByRole("button", { name: "Put first: Creamy Pumpkin Pie" }),
    );
    expect(push).toHaveBeenLastCalledWith("/compare?r=creamy-pie,pie", {
      scroll: false,
    });
    await userEvent.click(
      screen.getByRole("button", { name: "Remove Pumpkin Pie" }),
    );
    expect(push).toHaveBeenLastCalledWith("/compare?r=creamy-pie", {
      scroll: false,
    });
    expect(screen.getByRole("heading", { level: 1 })).toHaveFocus();
  });

  it("keeps a change in the browser on the public site", async () => {
    const pushState = vi.spyOn(window.history, "pushState");
    show("r=pie,creamy-pie", { inBrowser: true });
    await userEvent.click(
      screen.getByRole("button", { name: "Remove Pumpkin Pie" }),
    );
    expect(push).not.toHaveBeenCalled();
    expect(pushState).toHaveBeenCalledWith(null, "", "/compare?r=creamy-pie");
    pushState.mockRestore();
  });

  it("says when a recipe in the link is gone, or couldn't be read", async () => {
    show("r=pie,gone");
    expect(
      screen.getByText("One recipe in this link isn't here any more."),
    ).toBeInTheDocument();
    cleanup();
    const onRetry = vi.fn();
    search = "r=pie";
    render(
      inClient(
        <ComparePage read={{}} trouble="No connection." onRetry={onRetry} />,
      ),
    );
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(onRetry).toHaveBeenCalled();
  });
});
