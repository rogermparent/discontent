import {
  cleanup,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readMenuHash } from "../websites/recipe-website/common/util/menuLink";
import { findDrinks } from "../websites/recipe-website/editor/src/drinkMenu/DrinkFinder";
import { MenuMaker } from "../websites/recipe-website/editor/src/drinkMenu/MenuMaker";

const drink = (
  slug: string,
  name: string,
  contents: string[],
  meta: string[],
  zeroProof = false,
) => ({
  slug,
  name,
  menuName: name.replace(/ \(.*/, ""),
  in: contents,
  meta,
  zeroProof,
});
const DATA = {
  drinks: [
    drink("gimlet", "Gimlet", ["gin", "lime juice"], ["Gin", "Sour"]),
    drink("negroni-imbibe", "Negroni (Imbibe)", ["gin", "Campari"], ["Gin"]),
    drink(
      "negroni-thekitchn",
      "Negroni (The Kitchn)",
      ["gin", "Campari"],
      ["Gin"],
    ),
    drink("virgin-mojito", "Virgin Mojito", ["mint", "lime juice"], [], true),
  ],
  plans: [
    {
      slug: "nye",
      name: "New Year's Eve",
      drinks: ["virgin-mojito", "gimlet"],
    },
  ],
};
const SITE = "https://recipes.example.com";

/** What the made-up public site has. */
let published: string[] | "down";

beforeEach(() => {
  published = ["gimlet", "negroni-imbibe", "virgin-mojito"];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      if (published === "down") throw new TypeError("Failed to fetch");
      const slug = /\/menu\/drink\/(.+)\.json$/.exec(url)![1];
      return published.includes(slug)
        ? Response.json({ name: slug, in: [] })
        : new Response("no", { status: 404 });
    }),
  );
});

afterEach(async () => {
  /* The menu is kept in the browser: each test starts with none. */
  const reset = screen.queryByRole("button", { name: "Start over" });
  if (reset) await userEvent.click(reset);
  cleanup();
  localStorage.clear();
  vi.unstubAllGlobals();
});

const guestLink = () =>
  screen.getByRole("link", { name: "See it as a guest" }).getAttribute("href")!;
const menu = () => readMenuHash(new URL(guestLink()).hash);

describe("the menu maker", () => {
  it("puts drinks on the menu, in order, in a code for the public site", async () => {
    const user = userEvent.setup();
    render(<MenuMaker data={DATA} siteAddress={SITE} />);
    expect(screen.queryByRole("img", { name: /QR code/ })).toBeNull();

    await user.type(screen.getByLabelText("Find a drink"), "negroni");
    await user.click(
      screen.getByRole("button", { name: "Add Negroni (Imbibe)" }),
    );
    await user.clear(screen.getByLabelText("Find a drink"));
    await user.click(screen.getByRole("button", { name: "Add Gimlet" }));
    await user.click(screen.getByRole("button", { name: "Move Gimlet up" }));
    await user.type(screen.getByLabelText("Title"), "Friday");
    await user.type(screen.getByLabelText("Also on offer"), "Beer");

    expect(guestLink().startsWith(`${SITE}/menu#`)).toBe(true);
    expect(menu()).toEqual({
      title: "Friday",
      also: "Beer",
      drinks: [{ slug: "gimlet" }, { slug: "negroni-imbibe" }],
    });
    expect(
      screen.getByRole("img", { name: "QR code for Friday" }),
    ).toBeInTheDocument();
    await waitFor(() =>
      expect(screen.getByTestId("menu-live")).toHaveTextContent(
        "Ready: your public site has every drink.",
      ),
    );

    await user.click(screen.getByRole("button", { name: "Take Gimlet off" }));
    expect(menu().drinks).toEqual([{ slug: "negroni-imbibe" }]);
  });

  it("starts from a plan, and takes its name when there is no title", async () => {
    const user = userEvent.setup();
    render(<MenuMaker data={DATA} siteAddress={SITE} />);
    await user.selectOptions(
      screen.getByLabelText("From a plan or collection"),
      "nye",
    );
    expect(menu()).toMatchObject({
      title: "New Year's Eve",
      drinks: [{ slug: "virgin-mojito" }, { slug: "gimlet" }],
    });
    /* Still there when the page is opened again. */
    cleanup();
    render(<MenuMaker data={DATA} siteAddress={SITE} />);
    expect(
      within(screen.getByTestId("menu-drinks")).getAllByRole("listitem"),
    ).toHaveLength(2);
  });

  it("says what isn't on the public site, and gives the guest its name", async () => {
    const user = userEvent.setup();
    published = ["gimlet"];
    render(<MenuMaker data={DATA} siteAddress={SITE} />);
    await user.click(screen.getByRole("button", { name: "Add Gimlet" }));
    await user.click(screen.getByRole("button", { name: "Add Virgin Mojito" }));
    await waitFor(() =>
      expect(screen.getByTestId("menu-live")).toHaveTextContent(
        "Guests will see only the name of Virgin Mojito until you Build and Deploy your public site again.",
      ),
    );
    expect(menu().drinks).toEqual([
      { slug: "gimlet" },
      { slug: "virgin-mojito", name: "Virgin Mojito" },
    ]);
  });

  it("says when the public site has no menu at all, or can't be reached", async () => {
    const user = userEvent.setup();
    published = [];
    render(<MenuMaker data={DATA} siteAddress={SITE} />);
    await user.click(screen.getByRole("button", { name: "Add Gimlet" }));
    await waitFor(() =>
      expect(screen.getByTestId("menu-live")).toHaveTextContent(
        /^Not ready to share/,
      ),
    );
    await user.click(screen.getByRole("button", { name: "Start over" }));
    published = "down";
    await user.click(screen.getByRole("button", { name: "Add Virgin Mojito" }));
    await waitFor(() =>
      expect(screen.getByTestId("menu-live")).toHaveTextContent(
        /^Couldn't reach/,
      ),
    );
  });

  it("needs an address guests can open, and one typed here wins", async () => {
    const user = userEvent.setup();
    render(<MenuMaker data={DATA} />);
    await user.click(screen.getByRole("button", { name: "Add Gimlet" }));
    expect(screen.queryByRole("img", { name: /QR code/ })).toBeNull();

    const field = screen.getByLabelText("Your public site's address");
    await user.type(field, "http://192.168.1.20:3000");
    await user.click(screen.getByRole("button", { name: "Save" }));
    expect(screen.getByRole("alert")).toHaveTextContent(
      /only works on this network/,
    );
    await user.clear(field);
    await user.type(field, "book.example.org");
    await user.click(screen.getByRole("button", { name: "Save" }));
    expect(screen.getByTestId("menu-address")).toHaveTextContent(
      "book.example.org",
    );
    expect(guestLink().startsWith("https://book.example.org/menu#")).toBe(true);
  });
});

describe("finding a drink", () => {
  it("matches every word, by name, kind or what is in it", () => {
    const found = (query: string, zero = false) =>
      findDrinks(DATA.drinks, query, zero).map(({ slug }) => slug);
    expect(found("gin sour")).toEqual(["gimlet"]);
    expect(found("NEGRO")).toHaveLength(2);
    expect(found("campari imbibe")).toEqual(["negroni-imbibe"]);
    expect(found("zero")).toEqual(["virgin-mojito"]);
    expect(found("", true)).toEqual(["virgin-mojito"]);
  });
});
