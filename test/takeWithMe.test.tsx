import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { KeptHere } from "../websites/recipe-website/editor/src/app/(editor)/(settings)/settings/this-device/KeptHere";
import { markKeptCopy } from "../websites/recipe-website/editor/src/pwa/offlineState";
import { OVERNIGHT_TAG } from "../websites/recipe-website/editor/src/pwa/overnight";
import { TakeWithMe } from "../websites/recipe-website/editor/src/taken/TakeWithMe";
import {
  photoPath,
  planNeeds,
} from "../websites/recipe-website/editor/src/taken/planNeeds";
import {
  isDue,
  refreshTaken,
  type TakenPlan,
} from "../websites/recipe-website/editor/src/taken/taken";
import {
  holdsLabel,
  sizeLabel,
} from "../websites/recipe-website/editor/src/taken/words";
import type { Library } from "../websites/recipe-website/common/library/library";

/*
 * Plans taken along, the page's side (`docs/taken-plans.md`): what a plan
 * needs, worked out from the library; "Take it with me" on a plan's page; the
 * refresh at home; and Settings › On this device. The worker's side is
 * `takenPlans.test.ts`; here it is played.
 */

const recipe = (name: string, more = {}) => ({ name, date: 1, ...more });
const library = (over: Partial<Library> = {}): Library =>
  ({
    format: 1,
    asOf: 100,
    recipes: {
      pie: recipe("Pie", {
        image: "my pie.jpg",
        ingredients: [{ ingredient: "1 [crust](/recipe/old-crust)" }],
      }),
      crust: recipe("Crust", {
        image: "crust.jpg",
        formerSlugs: ["old-crust"],
        notes: [{ text: "For [pie](https://recipes.example/recipe/pie)" }],
      }),
      stew: recipe("Stew"),
      soup: recipe("Soup", { image: "soup.jpg" }),
      cake: recipe("Cake", { image: "cake.jpg" }),
    },
    versions: {},
    groups: {
      cabin: {
        name: "Cabin weekend",
        date: 1,
        kind: "meal-plan",
        image: "cabin.jpg",
        formerSlugs: ["cabin-trip"],
        items: [
          { recipe: "pie" },
          { recipe: "stew" },
          { recipe: "pie", label: "Again" },
          { recipe: "lost" },
          { group: "soups" },
        ],
      },
      soups: {
        name: "Soups",
        date: 1,
        kind: "meal-plan",
        items: [{ recipe: "soup" }, { group: "cabin" }],
      },
    },
    tree: {},
    terms: {},
    features: [],
    grams: [],
    nutrition: { entries: [] },
    ...over,
  }) as unknown as Library;

const plan = (over: Partial<TakenPlan> = {}): TakenPlan => ({
  slug: "cabin",
  name: "Cabin weekend",
  recipes: 3,
  photos: 4,
  done: 4,
  gone: 0,
  bytes: 3_200_000,
  list: null,
  state: "ready",
  from: Date.now(),
  checkedAt: Date.now(),
  ...over,
});

/** The worker: what it holds, and what the page posted to it. */
const played = {
  plans: [] as TakenPlan[],
  libraryAsOf: 100,
  away: false,
  answers: true,
  posts: [] as Record<string, unknown>[],
  library: library() as Library | undefined,
  source: "editor",
};
const container = new EventTarget();
function tell(slug: string, next: TakenPlan | null) {
  played.plans = [
    ...played.plans.filter((each) => each.slug !== slug),
    ...(next ? [next] : []),
  ];
  act(() => {
    container.dispatchEvent(
      Object.assign(new Event("message"), {
        data: { type: "taken-plan", slug, plan: next },
      }),
    );
  });
}
const kind = (count: number, bytes: number, at: number | null = null) => ({
  count,
  bytes,
  oldest: at,
  newest: at,
});
const controller = {
  postMessage(message: { type: string }, ports: MessagePort[] = []) {
    const reply = (answer: unknown) => ports[0]?.postMessage(answer);
    if (message.type === "taken") {
      const { plans, libraryAsOf, away } = played;
      return reply({ plans, libraryAsOf, away });
    }
    if (message.type === "kept-here") {
      return reply({
        kinds: {
          library: kind(412, 1_400_000, Date.now()),
          search: kind(5, 900_000, Date.now()),
          saved: kind(0, 0),
          taken: kind(4, 3_200_000),
          pages: kind(1, 50_000, Date.now()),
          files: kind(200, 4_000_000),
          shell: kind(2, 100_000),
        },
      });
    }
    played.posts.push(message);
    if (message.type === "take-library") return reply({ kept: played.answers });
    if (message.type === "leave-plan") {
      tell((message as unknown as { slug: string }).slug, null);
      return reply({ left: true });
    }
  },
};
const posted = (type: string) =>
  played.posts.filter((message) => message.type === type);

beforeEach(() => {
  Object.assign(played, {
    plans: [],
    libraryAsOf: 100,
    away: false,
    answers: true,
    posts: [],
    library: library(),
    source: "editor",
  });
  Object.defineProperty(navigator, "serviceWorker", {
    configurable: true,
    value: Object.assign(container, { controller }),
  });
  vi.stubGlobal("fetch", async () =>
    played.library
      ? Response.json(played.library, {
          headers: {
            "x-library-source": played.source,
            "x-library-as-of": String(played.libraryAsOf),
          },
        })
      : new Response(null, { status: 404 }),
  );
});
afterEach(() => {
  cleanup();
  markKeptCopy(false);
  vi.unstubAllGlobals();
  Reflect.deleteProperty(navigator, "serviceWorker");
  localStorage.clear();
});

describe("what a plan needs", () => {
  it("is one photo of each recipe, its sub-plans' and links' included", () => {
    const needs = planNeeds(library(), "cabin", 1080)!;
    expect(needs).toMatchObject({ slug: "cabin", recipes: 3 });
    expect(needs.photos.map((path) => path.split("/")[4])).toEqual([
      "cabin",
      "pie",
      "soup",
      "crust",
    ]);
    /* The address the page itself will ask for, a space and all. */
    expect(needs.photos[1]).toBe(
      "/image/uploads/recipe/pie/uploads/my%20pie.jpg/my%20pie-w1080q75.webp",
    );
  });

  it("follows a renamed plan, and says when there is none", () => {
    expect(planNeeds(library(), "cabin-trip")?.slug).toBe("cabin");
    expect(planNeeds(library(), "gone")).toBeUndefined();
  });

  it("takes the size that covers the screen, and none over 2048", () => {
    const width = (need: number) =>
      Number(/-w(\d+)q/.exec(photoPath("recipe", "a", "a.jpg", need)!)![1]);
    expect(width(1000)).toBeGreaterThanOrEqual(1000);
    expect(width(1000)).toBeLessThan(1300);
    expect(width(5000)).toBeLessThanOrEqual(2048);
    expect(width(5000)).toBeGreaterThan(1500);
  });
});

describe("Take it with me", () => {
  const LIST = { id: "01J", name: "Cabin" };

  it("isn't offered where no worker runs", async () => {
    Reflect.deleteProperty(navigator, "serviceWorker");
    render(<TakeWithMe slug="cabin" />);
    await act(async () => undefined);
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("gets the newest recipes, then the plan, and says when it's ready", async () => {
    render(<TakeWithMe slug="cabin" list={LIST} />);
    fireEvent.click(
      await screen.findByRole("button", { name: "Take it with me" }),
    );
    await waitFor(() => expect(posted("take-plan")).toHaveLength(1));
    expect(played.posts[0].type).toBe("take-library");
    expect(posted("take-plan")[0]).toMatchObject({
      plan: {
        slug: "cabin",
        name: "Cabin weekend",
        recipes: 3,
        from: 100,
        list: { name: "Cabin", pages: ["/shopping", "/shopping?list=01J"] },
      },
    });
    const list = { name: "Cabin", pages: ["/shopping", "/shopping?list=01J"] };
    tell("cabin", plan({ state: "taking", done: 1, list }));
    expect(screen.getByRole("status")).toHaveTextContent(
      "Getting it ready: 1 of 4 photos",
    );
    tell("cabin", plan({ list, gone: 1 }));
    expect(screen.getByRole("status")).toHaveTextContent(
      /3 recipes, 3 photos and the list “Cabin”\..*3\.2 MB of photos\./,
    );
  });

  it("says so when the editor doesn't answer", async () => {
    played.answers = false;
    render(<TakeWithMe slug="cabin" />);
    fireEvent.click(
      await screen.findByRole("button", { name: "Take it with me" }),
    );
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "The editor isn’t answering, so nothing was fetched.",
    );
    expect(posted("take-plan")).toEqual([]);
  });

  it("says what is missing, and can carry on or let it go", async () => {
    played.plans = [plan({ state: "unfinished", why: "full", done: 2 })];
    render(<TakeWithMe slug="cabin" />);
    expect(await screen.findByRole("status")).toHaveTextContent(
      "Not all here yet. This device has no room for all of it. 2 of 4 photos.",
    );
    screen.getByRole("button", { name: "Carry on" });
    fireEvent.click(
      screen.getByRole("button", { name: "Remove from this device" }),
    );
    expect(
      await screen.findByRole("button", { name: "Take it with me" }),
    ).toBeVisible();
  });

  it("follows the plan onto a list made since, once", async () => {
    played.plans = [plan()];
    const { rerender } = render(<TakeWithMe slug="cabin" />);
    expect(await screen.findByRole("status")).toHaveTextContent(
      "It isn’t on a shopping list yet.",
    );
    expect(played.posts).toEqual([]);
    rerender(<TakeWithMe slug="cabin" list={LIST} />);
    await waitFor(() => expect(posted("take-plan")).toHaveLength(1));
    rerender(<TakeWithMe slug="cabin" list={{ ...LIST }} />);
    await act(async () => undefined);
    expect(posted("take-plan")).toHaveLength(1);

    /* And off it again. */
    tell(
      "cabin",
      plan({
        list: { name: "Cabin", pages: ["/shopping", "/shopping?list=01J"] },
      }),
    );
    rerender(<TakeWithMe slug="cabin" />);
    await waitFor(() => expect(posted("take-plan")).toHaveLength(2));
    expect(posted("take-plan")[1]).toMatchObject({ plan: { list: null } });
  });

  it("only says what is here with the editor out of reach", async () => {
    markKeptCopy(true);
    const { unmount } = render(<TakeWithMe slug="cabin" />);
    await act(async () => undefined);
    expect(screen.getByTestId("take-with-me")).toBeEmptyDOMElement();
    unmount();
    played.plans = [plan()];
    render(<TakeWithMe slug="cabin" />);
    expect(await screen.findByRole("status")).toHaveTextContent("Ready to go");
    expect(screen.queryByRole("button")).toBeNull();
  });
});

describe("the refresh at home", () => {
  it("is due when cut short, when the recipes moved, and after an hour", () => {
    const now = Date.now();
    const at = (over = {}) => isDue(plan({ from: 50, ...over }), 50, now);
    expect(at()).toBe(false);
    expect(at({ state: "unfinished" })).toBe(true);
    expect(at({ from: 49 })).toBe(true);
    expect(at({ checkedAt: now - 61 * 60_000 })).toBe(true);
  });

  it("goes over the plans that are due, quietly", async () => {
    const list = { name: "Main list", pages: ["/shopping"] };
    played.plans = [plan({ from: 50, list }), plan({ slug: "soups" })];
    await refreshTaken();
    expect(played.posts).toMatchObject([
      { type: "take-plan", quiet: true, plan: { slug: "cabin", list } },
    ]);
  });

  it("follows a rename, and lets a deleted plan go", async () => {
    played.plans = [
      plan({ slug: "cabin-trip", from: 50 }),
      plan({ slug: "gone", from: 50 }),
    ];
    await refreshTaken();
    expect(posted("take-plan")).toMatchObject([
      { quiet: false, plan: { slug: "cabin" } },
    ]);
    expect(posted("leave-plan").map(({ slug }) => slug)).toEqual([
      "cabin-trip",
      "gone",
    ]);
  });

  it("does nothing away, or over the public site's recipes", async () => {
    played.plans = [plan({ slug: "gone", from: 50 })];
    played.away = true;
    await refreshTaken();
    played.away = false;
    played.source = "site";
    await refreshTaken();
    expect(played.posts).toEqual([]);
  });
});

describe("Settings › On this device", () => {
  const storage = (promised: boolean, answer = promised) => {
    const persist = vi.fn(async () => answer);
    Object.defineProperty(navigator, "storage", {
      configurable: true,
      value: {
        estimate: async () => ({ usage: 9_650_000, quota: 12e9 }),
        persisted: async () => promised,
        persist,
      },
    });
    return persist;
  };
  afterEach(() => {
    Reflect.deleteProperty(navigator, "storage");
  });

  it("lists what is kept, how big and how old", async () => {
    storage(true);
    played.plans = [plan()];
    render(<KeptHere />);
    const here = await screen.findByTestId("kept-here");
    expect(here).toHaveTextContent(/412 recipes, as of .+1\.4 MB/);
    expect(here).toHaveTextContent(/The app itself.+4\.1 MB/);
    expect(here).toHaveTextContent(
      "The app uses 9.7 MB on this device, out of about 12 GB",
    );
    expect(here).toHaveTextContent("This browser promised not to clear it");
    const row = screen.getByTestId("taken-plan");
    expect(row).toHaveTextContent("Ready: 3 recipes and 4 photos.");
    fireEvent.click(within(row).getByRole("button", { name: /^Remove/ }));
    await waitFor(() => expect(screen.queryByTestId("taken-plan")).toBeNull());
    expect(here).toHaveTextContent("None yet.");
  });

  it("says whether the browser brings it up to date by itself", async () => {
    storage(true);
    const { unmount } = render(<KeptHere />);
    const said = async () =>
      (await screen.findByTestId("kept-overnight")).textContent;
    expect(await said()).toContain("can’t do it with the app closed");
    unmount();

    let tags: string[] = [];
    Object.assign(container, {
      getRegistration: async () => ({
        periodicSync: { getTags: async () => tags },
      }),
    });
    const tab = render(<KeptHere />);
    expect(await said()).toContain("Install it");
    tab.unmount();

    tags = [OVERNIGHT_TAG];
    render(<KeptHere />);
    expect(await said()).toContain("about once a day");
    Reflect.deleteProperty(container, "getRegistration");
  });

  it("asks the browser to keep it only when pressed, and says a no", async () => {
    const persist = storage(false);
    render(<KeptHere />);
    const button = await screen.findByRole("button", { name: "Ask it not to" });
    expect(persist).not.toHaveBeenCalled();
    fireEvent.click(button);
    expect(await screen.findByText(/It said no for now/)).toBeVisible();
    expect(persist).toHaveBeenCalledOnce();
  });

  it("says when this browser keeps nothing", async () => {
    storage(false);
    Object.assign(container, { controller: null });
    render(<KeptHere />);
    expect(await screen.findByTestId("kept-nothing")).toBeVisible();
  });
});

describe("its words", () => {
  it("say sizes as a phone's settings do", () => {
    expect([0, 1_000, 45_600, 3_200_000, 999_700, 14e6].map(sizeLabel)).toEqual(
      ["under 1 KB", "1 KB", "46 KB", "3.2 MB", "1 MB", "14 MB"],
    );
  });

  it("name only what is here", () => {
    expect(holdsLabel(plan({ recipes: 1, photos: 0, done: 0 }))).toBe(
      "1 recipe",
    );
  });
});
