// Export's "A link they can tick" on `/shopping`: when it is offered, what the
// link is, and what is said when it can't be.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { ExportList } from "../websites/recipe-website/common/components/ShoppingPage/ExportList";
import { ShareSiteProvider } from "../websites/recipe-website/common/components/ShoppingPage/ShareSite";
import type { PublicSite } from "../websites/recipe-website/common/components/View/SendRecipe/useLinkState";
import { browserListSettings } from "../websites/recipe-website/common/util/browserShoppingLists";
import { readListHash } from "../websites/recipe-website/common/util/listLink";
import { buildShoppingView } from "../websites/recipe-website/common/util/shoppingView";

const SITE = "https://recipes.example.com";
const view = buildShoppingView(
  [{ id: "01a", text: "4 lemons", manual: true }],
  browserListSettings({}),
  [],
);

const answer = vi.fn();
beforeEach(() => {
  answer.mockReset();
  answer.mockImplementation(async () => new Response("shared-list:"));
  vi.stubGlobal("fetch", answer);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function open(site?: PublicSite) {
  const list = <ExportList view={view} store="all" title="Cabin" />;
  render(
    site ? <ShareSiteProvider site={site}>{list}</ShareSiteProvider> : list,
  );
  fireEvent.click(screen.getByTestId("shopping-export"));
}
const link = () => screen.getByRole("radio", { name: /A link they can tick/ });
const shown = () =>
  (screen.getByTestId("shopping-export-text") as HTMLTextAreaElement).value;

describe("Export › A link they can tick", () => {
  it("is on once the public site has the page, and copies the link", async () => {
    const writeText = vi.fn(async () => {});
    vi.stubGlobal("navigator", { clipboard: { writeText } });
    open({ address: SITE, owner: true });
    expect(link()).toBeDisabled();
    await waitFor(() => expect(link()).toBeEnabled());
    expect(answer.mock.calls[0][0]).toBe(`${SITE}/list/list.js`);
    /* Text stays what is picked first. */
    expect(shown()).toBe("4 lemons");

    fireEvent.click(link());
    const url = `${SITE}/list#t=Cabin&a=Produce&i=4+lemons&n=1`;
    expect(shown()).toBe(url);
    expect(
      screen.getByText(/holds 1 line and the name “Cabin”/),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Copy" }));
    await screen.findByText("Copied a link to 1 line.");
    expect(writeText).toHaveBeenCalledWith(url);
  });

  it("takes what waits for a second trip along, under its day", async () => {
    vi.stubGlobal("navigator", {});
    const waits = buildShoppingView(
      [{ id: "01b", text: "1 lb cod", manual: true }],
      browserListSettings({}),
      [],
    );
    render(
      <ShareSiteProvider site={{ address: SITE, owner: true }}>
        <ExportList
          view={view}
          store="all"
          title="Cabin"
          later={{
            day: "2027-01-07",
            name: "Thursday",
            ids: ["01b"],
            view: waits,
          }}
        />
      </ShareSiteProvider>,
    );
    fireEvent.click(screen.getByTestId("shopping-export"));
    await waitFor(() => expect(link()).toBeEnabled());
    fireEvent.click(link());
    expect(shown()).not.toContain("cod");
    fireEvent.click(
      screen.getByRole("checkbox", { name: "Add what waits for Thursday (1)" }),
    );
    expect(readListHash(shown().split("#")[1])).toEqual({
      title: "Cabin",
      sections: [
        { name: "Produce", lines: ["4 lemons"] },
        {
          name: expect.stringMatching(/^Thursday · /),
          lines: ["1 lb cod"],
        },
      ],
      missing: 0,
    });
    expect(screen.getByText(/holds 2 lines/)).toBeInTheDocument();
    /* As text again, both are there too. */
    fireEvent.click(screen.getAllByRole("radio")[0]);
    expect(shown()).toBe("4 lemons\n1 lb cod");
  });

  it("shares the link as a link", async () => {
    const share = vi.fn(async () => {});
    vi.stubGlobal("navigator", { share });
    open({ address: SITE, owner: true });
    await waitFor(() => expect(link()).toBeEnabled());
    fireEvent.click(link());
    fireEvent.click(screen.getByRole("button", { name: "Share" }));
    expect(share).toHaveBeenCalledWith({
      title: "Cabin",
      url: `${SITE}/list#t=Cabin&a=Produce&i=4+lemons&n=1`,
    });
  });

  it.each([
    [404, /Build and Deploy it/],
    [500, /Couldn’t reach your public site/],
  ])(
    "stays off when the site answers %i, and says why",
    async (status, why) => {
      answer.mockImplementation(async () => new Response("", { status }));
      open({ address: SITE, owner: true });
      await screen.findByText(why);
      expect(link()).toBeDisabled();
      expect(shown()).toBe("4 lemons");
    },
  );

  it("says where to set the address, and asks nothing without one", () => {
    open({ owner: true });
    expect(
      screen.getByRole("link", { name: "Settings › Export" }),
    ).toHaveAttribute("href", "/export");
    expect(answer).not.toHaveBeenCalled();
  });

  it("isn't there where no page says which site it is", () => {
    open();
    expect(screen.getAllByRole("radio")).toHaveLength(2);
  });
});

describe("Export › To my todo app", () => {
  const choose = () =>
    fireEvent.click(screen.getByRole("radio", { name: /To my todo app/ }));

  it("opens the list there, and remembers where that is", () => {
    localStorage.clear();
    open({ owner: true });
    choose();
    expect(screen.getByRole("button", { name: "Send 1 line" })).toBeDisabled();
    fireEvent.change(screen.getByLabelText("Your todo app’s address"), {
      target: { value: "localhost:3005" },
    });
    const send = screen.getByRole("link", { name: "Send 1 line" });
    const url = "http://localhost:3005/bring#t=Cabin&a=Produce&i=4+lemons&n=1";
    expect(send).toHaveAttribute("href", url);
    send.addEventListener("click", (event) => event.preventDefault());
    fireEvent.click(send);

    cleanup();
    open({ owner: true });
    choose();
    expect(screen.getByRole("link", { name: "Send 1 line" })).toHaveAttribute(
      "href",
      url,
    );
  });

  it("puts each store's lines on a list of their own, unless told not to", () => {
    localStorage.clear();
    const plain = browserListSettings({});
    const stores = buildShoppingView(
      [
        { id: "01a", text: "4 lemons", manual: true, store: "coop" },
        { id: "01b", text: "tap washer", manual: true, store: "hardware" },
      ],
      {
        ...plain,
        features: { ...plain.features, stores: true },
        stores: [
          { id: "coop", name: "Co-op" },
          { id: "hardware", name: "Hardware store" },
        ],
        defaultStore: "coop",
      },
      [],
    );
    render(
      <ShareSiteProvider site={{ owner: true }}>
        <ExportList view={stores} store="all" title="Cabin" />
      </ShareSiteProvider>,
    );
    fireEvent.click(screen.getByTestId("shopping-export"));
    choose();
    fireEvent.change(screen.getByLabelText("Your todo app’s address"), {
      target: { value: "https://todo.example.com/list/1" },
    });
    const sent = () =>
      readListHash(
        new URL(
          screen
            .getByRole("link", { name: "Send 2 lines" })
            .getAttribute("href")!,
        ).hash,
      ).sections.map(({ list }) => list);
    expect(sent()).toEqual(["Co-op", "Hardware store"]);
    fireEvent.click(screen.getByRole("checkbox", { name: /each store/ }));
    expect(sent()).toEqual([undefined, undefined]);
  });

  it("is only for whoever runs the site", () => {
    open({ address: SITE });
    expect(screen.queryByRole("radio", { name: /todo app/ })).toBeNull();
  });
});
