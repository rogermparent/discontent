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
import {
  editorReach,
  readEditorAddress,
} from "recipe-website-common/util/recipeLink";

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
const link = () =>
  screen.getByRole("radio", { name: "Link to your public site" });
const editorLink = () =>
  screen.getByRole("radio", { name: "Link to this editor" });
/** The page as a build of the public site writes it, with its recipe's mark. */
const marked = (version: string, photo?: string) =>
  `<meta name="recipe-version" content="${version}"/>${
    photo ? `<meta name="recipe-photo" content="${photo}"/>` : ""
  }${PAGE}`;
const BUILT = Date.UTC(2026, 11, 24, 18);
/** The public site: its page for the recipe, and when it was built. */
const publicSite = (page: string) =>
  vi.fn(async (url: string) =>
    url.endsWith("/library/about")
      ? Response.json({ asOf: BUILT })
      : new Response(page),
  );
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
    await screen.findByText("Anyone can open it.");
    expect(ask.mock.calls.map(([url]) => url)).toContain(
      `${SITE}/recipe/cookies`,
    );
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
    [500, "", /Couldn’t reach recipes.example.com/],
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
    await screen.findByText(/Couldn’t reach recipes.example.com/);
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
    expect(screen.queryByRole("radio", { name: /link/i })).toBeNull();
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

  it.each([
    ["the same recipe", marked("abc", "100"), /up to date\.$/, false],
    ["a changed one", marked("xyz", "100"), /an older version\.$/, true],
    /* A new photo often has the old one's name, `image.jpg`. */
    ["a new photo", marked("abc", "99"), /an older version\.$/, true],
    ["a page that tells no photo", marked("abc"), /up to date\.$/, false],
    ["a page built before the marks", PAGE, /until your next Deploy/, false],
  ])("says of %s whether it is as old", async (_, page, says, older) => {
    vi.stubGlobal("fetch", publicSite(page));
    show({
      address: SITE,
      owner: true,
      mark: { version: "abc", photo: "100" },
    });
    await screen.findByText(says);
    /* Still the link to send: it opens for whoever gets it. */
    expect((link() as HTMLInputElement).checked).toBe(true);
    const note = screen.queryByTestId("older-copy");
    expect(Boolean(note)).toBe(older);
    if (!note) return;
    expect(note.textContent).toMatch(/changed since .* built on .*2026/);
    expect(
      screen
        .getByRole("link", { name: "Build and Deploy" })
        .getAttribute("href"),
    ).toBe("/export");
    /* Only the public site's link opens the older one. */
    fireEvent.click(editorLink());
    expect(screen.queryByTestId("older-copy")).toBeNull();
  });

  it("sends the editor's own link when it is picked, and says who can open it", async () => {
    vi.stubGlobal("fetch", answer(404));
    appState().set(recipeScale, "cookies", { input: "2", over: null });
    show({ address: SITE, owner: true });
    await screen.findByText(/Not on your public site yet/);
    expect((editorLink() as HTMLInputElement).checked).toBe(false);
    screen.getByText(/Opens on this computer only\. Opens at 2×\.$/);
    fireEvent.click(editorLink());
    fireEvent.click(screen.getByRole("button", { name: "Copy" }));
    await waitFor(() =>
      expect(writeText).toHaveBeenCalledWith(
        `${window.location.origin}/recipe/cookies?scale=2`,
      ),
    );
  });

  it.each([
    ["the address it is open at", "http://localhost:4000", undefined],
    [
      "the address set for it",
      "https://cook.example.net",
      "https://cook.example.net",
    ],
    ["a home network's", "https://192.168.1.20", undefined],
  ])(
    "won't call the editor the public site: %s",
    async (_, address, editor) => {
      const ask = answer(200, PAGE);
      vi.stubGlobal("fetch", ask);
      show({ address, editor, owner: true });
      screen.getByText(/address is set to this editor’s own/);
      expect((link() as HTMLInputElement).disabled).toBe(true);
      expect(ask).not.toHaveBeenCalled();
    },
  );

  it("links the editor by the address set for it", async () => {
    vi.stubGlobal("fetch", answer(200, PAGE));
    show({ address: SITE, editor: "https://kitchen.local", owner: true });
    fireEvent.click(editorLink());
    screen.getByText(/Opens only on your own network\./);
    fireEvent.click(screen.getByRole("button", { name: "Copy" }));
    await waitFor(() =>
      expect(writeText).toHaveBeenCalledWith(
        "https://kitchen.local/recipe/cookies",
      ),
    );
  });

  it("offers a visitor no link to the editor, here or on the public site", () => {
    vi.stubGlobal("fetch", answer(500));
    show({});
    expect(screen.getAllByRole("radio")).toHaveLength(1);
    cleanup();
    show({ address: SITE, here: true });
    expect(screen.getAllByRole("radio")).toHaveLength(2);
    expect(screen.queryByText(/editor/)).toBeNull();
  });
});

describe("readEditorAddress", () => {
  it("takes a home network's address, and refuses one that is nowhere else", () => {
    expect(readEditorAddress(" kitchen.local ")).toEqual({
      address: "https://kitchen.local",
    });
    expect(readEditorAddress("http://192.168.1.20:3000/")).toEqual({
      address: "http://192.168.1.20:3000",
    });
    for (const typed of [
      "http://localhost:3000",
      "https://kitchen.local/recipes",
      "not an address",
    ]) {
      expect(readEditorAddress(typed).problem, typed).toBeTruthy();
    }
  });
});

describe("editorReach", () => {
  it.each([
    ["http://localhost:3000", "computer"],
    ["http://127.0.0.1:3000", "computer"],
    ["http://192.168.1.20:3000", "network"],
    ["http://100.101.102.103:3000", "network"],
    ["https://kitchen.local", "network"],
    ["https://kitchen.tail1234.ts.net", "network"],
    ["https://kitchen", "network"],
    ["https://recipes.home.example.com", "name"],
  ])("%s: %s", (origin, reach) => {
    expect(editorReach(origin)).toBe(reach);
  });
});
