import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  PrintedSize,
  SendRecipe,
  type PublicSite,
} from "recipe-website-common/components/View/SendRecipe";
import { MultiplierProvider } from "recipe-website-common/components/View/Multiplier/Provider";
import { appState } from "recipe-website-common/state/appState";
import { recipeScale } from "recipe-website-common/state/kinds";

vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(),
  usePathname: () => "/recipe/cookies",
}));

const SITE = "https://recipes.example.com";
const PAGE = '<script type="application/ld+json">{"@type":"Recipe"}</script>';

const show = (site?: PublicSite) => {
  render(
    <MultiplierProvider slug="cookies">
      <SendRecipe
        slug="cookies"
        about="Chewy, with dark chocolate chips."
        photo={{ src: "/image/cookies.jpg" }}
        site={site}
        recipe={{
          name: "Brown Butter Cookies",
          times: {},
          ingredients: [
            { ingredient: '<Multiplyable baseNumber="2" /> cups flour' },
          ],
          instructions: [{ text: "Bake." }],
          notes: [],
        }}
      />
    </MultiplierProvider>,
  );
  fireEvent.click(
    screen.getByRole("button", { name: "Send or print this recipe" }),
  );
};
const answer = (status: number, body = "") =>
  vi.fn(async (_url: string) => new Response(body, { status }));
const link = () => screen.getByRole("radio", { name: "A link" });
const asText = () => screen.getByRole("radio", { name: "The recipe as text" });

const share = vi.fn(async (_data: ShareData) => undefined);
const writeText = vi.fn(async (_text: string) => undefined);

beforeEach(() => {
  share.mockClear();
  writeText.mockClear();
  Object.assign(navigator, { share, clipboard: { writeText } });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.localStorage.clear();
});

describe("Print this recipe", () => {
  const print = vi.fn(() => {
    /* The page alone: the sheet has gone by then. */
    expect(screen.queryByRole("dialog")).toBeNull();
  });
  beforeEach(() => {
    print.mockClear();
    vi.stubGlobal("print", print);
  });

  it("closes the sheet, then prints", async () => {
    show();
    fireEvent.click(screen.getByRole("button", { name: "Print" }));
    await waitFor(() => expect(print).toHaveBeenCalledTimes(1));
  });

  it("does not print when the sheet is only closed", async () => {
    show();
    fireEvent.keyDown(document.activeElement!, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await new Promise((done) => setTimeout(done, 20));
    expect(print).not.toHaveBeenCalled();
  });

  it("names the size on the button and on the paper", () => {
    appState().set(recipeScale, "cookies", { input: "3/2", over: null });
    show();
    expect(screen.getByRole("button", { name: "Print at 1½×" })).toBeTruthy();
    cleanup();
    const paper = (drinkBase?: number) =>
      render(
        <MultiplierProvider slug="cookies" drinkBase={drinkBase}>
          <PrintedSize />
        </MultiplierProvider>,
      ).container.textContent;
    expect(paper()).toMatch(/^Made at 1½×: the amounts are for 1½× the recipe/);
    expect(paper(2)).toBe("Amounts for 3 drinks.");
    appState().set(recipeScale, "cookies", undefined);
    expect(paper()).toBe("");
  });
});

describe("Send this recipe", () => {
  it("sends the public site's address, once the site says it has the recipe", async () => {
    const ask = answer(200, PAGE);
    vi.stubGlobal("fetch", ask);
    show({ address: SITE, owner: true });
    const send = screen.getByRole("button", { name: "Send" });
    /* Not before the answer. */
    expect((send as HTMLButtonElement).disabled).toBe(true);
    await screen.findByText("Opens your public site, with the photo");
    expect(ask.mock.calls[0][0]).toBe(`${SITE}/recipe/cookies`);
    fireEvent.click(send);
    await waitFor(() =>
      expect(share).toHaveBeenCalledWith({
        title: "Brown Butter Cookies",
        url: `${SITE}/recipe/cookies`,
      }),
    );
  });

  it.each([
    [404, "", /Not on your public site yet/],
    /* A host that answers a missing page with its homepage. */
    [200, "<h1>Recipes</h1>", /Not on your public site yet/],
    [500, "", /Couldn’t reach the public site/],
  ])(
    "offers no link when the site answers %i %s",
    async (status, body, says) => {
      vi.stubGlobal("fetch", answer(status, body));
      show({ address: SITE, owner: true });
      await screen.findByText(says);
      expect((link() as HTMLInputElement).disabled).toBe(true);
      expect((asText() as HTMLInputElement).checked).toBe(true);
      fireEvent.click(screen.getByRole("button", { name: "Send" }));
      await waitFor(() => expect(share).toHaveBeenCalledTimes(1));
      const [sent] = share.mock.calls[0];
      expect(sent.url).toBeUndefined();
      expect(sent.text).toContain("- 2 cups flour");
      expect(sent.text).not.toContain("http");
    },
  );

  it("offers no link when the site can't be reached", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new TypeError("Failed to fetch");
      }),
    );
    show({ address: SITE, owner: true });
    await screen.findByText(/Couldn’t reach the public site/);
    expect((link() as HTMLInputElement).disabled).toBe(true);
  });

  it("asks nothing with no address: the owner is told where to set it, a guest sees text alone", () => {
    const ask = answer(200, PAGE);
    vi.stubGlobal("fetch", ask);
    show({ owner: true });
    expect((link() as HTMLInputElement).disabled).toBe(true);
    expect(
      screen.getByRole("link", { name: "Settings › Export" }),
    ).toBeTruthy();
    cleanup();
    show({});
    expect(screen.queryByRole("radio", { name: "A link" })).toBeNull();
    expect((asText() as HTMLInputElement).checked).toBe(true);
    expect(ask).not.toHaveBeenCalled();
  });

  it("on the public site, links the page without asking", () => {
    const ask = answer(500);
    vi.stubGlobal("fetch", ask);
    show({ address: SITE, here: true });
    expect(screen.getByText("Opens this page, with the photo")).toBeTruthy();
    expect(ask).not.toHaveBeenCalled();
  });

  it("carries the scale on the screen, in the link and in the text", async () => {
    vi.stubGlobal("fetch", answer(200, PAGE));
    appState().set(recipeScale, "cookies", { input: "2", over: null });
    show({ address: SITE, here: true });
    expect(
      screen.getByText("Opens this page at 2×, with the photo"),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Copy" }));
    await waitFor(() =>
      expect(writeText).toHaveBeenCalledWith(`${SITE}/recipe/cookies?scale=2`),
    );
    fireEvent.click(asText());
    expect(screen.getByTestId("send-preview").textContent).toContain(
      "- 4 cups flour",
    );
    expect(screen.getByText("At the amounts on your screen, 2×")).toBeTruthy();
  });
});
