import { afterEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, within } from "@testing-library/react";

import { PageKeeperContext } from "recipe-website-common/context/PageKeeper";

/*
 * `/curator` opens on its jobs, and a job on its ask ("Pick a job",
 * 2026-12-26). The job decides what kind of ask it is. With none picked the
 * words are read, said, and asked about when they could mean either place. A
 * tap never writes in the box. `fetch` is stubbed: no editor, no model.
 */

const pushed = vi.hoisted(() => [] as string[]);

vi.mock("next/link", () => ({
  default: ({
    href,
    children,
    onNavigate,
  }: {
    href: string;
    children: unknown;
    onNavigate?: (event: { preventDefault: () => void }) => void;
  }) => (
    <a
      href={href}
      onClick={(event) => {
        event.preventDefault();
        onNavigate?.({ preventDefault: () => {} });
      }}
    >
      {children as never}
    </a>
  ),
}));
/* The address bar, as Next follows it: `pushState` changes the params. */
vi.mock("next/navigation", async () => {
  const { useSyncExternalStore } = await import("react");
  const push = window.history.pushState.bind(window.history);
  window.history.pushState = (...args) => {
    push(...args);
    window.dispatchEvent(new Event("address"));
  };
  return {
    useSearchParams: () =>
      new URLSearchParams(
        useSyncExternalStore(
          (changed) => {
            window.addEventListener("address", changed);
            return () => window.removeEventListener("address", changed);
          },
          () => window.location.search,
        ),
      ),
    useRouter: () => ({
      push: (href: string) => pushed.push(href),
      replace: (href: string) => pushed.push(href),
      refresh: () => {},
    }),
  };
});
window.scrollTo = () => {};

const { CuratorApp } =
  await import("../websites/recipe-website/editor/src/curator/CuratorApp");
const { readyAsks } =
  await import("../websites/recipe-website/editor/src/curator/ReadyAsks");
const { readAsk } =
  await import("../websites/recipe-website/editor/src/curator/readAsk");
const { JOBS, jobAsk, jobOf } =
  await import("../websites/recipe-website/editor/src/curator/jobs");
const { checkBuilt, wishReads } =
  await import("../websites/recipe-website/editor/controller/agent/askComposer");
const { guessAsk } =
  await import("../websites/recipe-website/editor/controller/agent/intents/guess");

afterEach(() => {
  vi.unstubAllGlobals();
  pushed.length = 0;
  window.history.replaceState(null, "", "/curator");
});

function stubStart(ok = true) {
  const fetchMock = vi.fn(async (_input: string | URL, _init?: RequestInit) =>
    ok
      ? Response.json({ job: "01RUN", status: "running" }, { status: 202 })
      : Response.json({ error: { message: "Busy." } }, { status: 409 }),
  );
  vi.stubGlobal("fetch", fetchMock);
  return () =>
    fetchMock.mock.calls
      .filter(([input]) => input === "/api/agent")
      .map(([, init]) => JSON.parse(String(init?.body)));
}

const CLAUDE = {
  id: "claude",
  words: "Claude Sonnet 5 through the API",
  name: "Claude Sonnet 5",
  api: "anthropic",
  search: true,
  newerWebTools: true,
} as const;
const LOCAL = {
  id: "local",
  words: "qwen3.5:9b on this machine",
  name: "qwen3.5:9b",
  api: "local",
  search: false,
  newerWebTools: false,
} as const;

/** The page at `at`: the jobs, a job's ask, or an ask handed over. */
function renderAsk({
  at = "/curator?job=ask",
  models,
  ...props
}: {
  at?: string;
  models?: Array<typeof CLAUDE | typeof LOCAL>;
  prompt?: string;
  promptIntent?: "mine" | "plan";
  whoSetting?: { model: "claude" | "local"; newerWebTools: boolean };
} = {}) {
  window.history.replaceState(null, "", at);
  return render(
    <CuratorApp
      setup={{
        model: "Claude Sonnet 5 through the API",
        api: "anthropic",
        search: true,
        newerWebTools: false,
        ...(models ? { models: [...models] } : {}),
      }}
      people={2}
      maxPrompt={4_000}
      maxTurns={40}
      {...props}
    />,
  );
}

const box = () => screen.getByLabelText("What are you after?");
const press = (name: string) =>
  act(async () => {
    fireEvent.click(screen.getByRole("button", { name }));
  });

const follow = (name: string | RegExp) =>
  act(async () => {
    fireEvent.click(screen.getByRole("link", { name }));
  });
const type = (value: string) => fireEvent.change(box(), { target: { value } });

describe("the jobs", () => {
  it("come first, each on its own row, and there is no box yet", () => {
    stubStart();
    renderAsk({ at: "/curator" });
    const jobs = screen.getByTestId("curator-jobs");
    expect(
      within(jobs).getByRole("heading", { name: "What do you need?" }),
    ).toBeInTheDocument();
    expect(
      within(jobs)
        .getAllByRole("link")
        .map((link) => link.getAttribute("href")),
    ).toEqual(JOBS.map(({ id }) => `/curator?job=${id}`));
    expect(screen.queryByLabelText("What are you after?")).toBeNull();
  });

  it("open their ask with an empty box, and All jobs goes back", async () => {
    const sent = stubStart();
    renderAsk({ at: "/curator" });
    await follow(/^Find new recipes online/);
    expect(window.location.search).toBe("?job=find");
    expect(
      screen.getByRole("heading", { name: "Find new recipes online" }),
    ).toHaveFocus();
    expect(box()).toHaveValue("");
    await follow("All jobs");
    expect(window.location.search).toBe("");
    expect(
      screen.getByRole("heading", { name: "What do you need?" }),
    ).toHaveFocus();
    /* In your own words, the box is where you are going. */
    await follow(/^Something else/);
    expect(box()).toHaveFocus();
    expect(sent()).toEqual([]);
  });

  it("decide what kind of ask it is, whatever the words say", async () => {
    const sent = stubStart();
    renderAsk({ at: "/curator?job=find" });
    type("recipes that work well with lime, from my recipes");
    await press("Ask");
    expect(sent()[0]).toMatchObject({
      prompt: "recipes that work well with lime, from my recipes",
      intent: "online",
    });
  });

  it("switch between online and your own in one tap, with the words kept", async () => {
    const sent = stubStart();
    renderAsk({ at: "/curator?job=mine" });
    type("find new recipes");
    await follow("Find new ones online instead");
    expect(box()).toHaveValue("find new recipes");
    await press("Ask");
    expect(sent()[0]).toMatchObject({
      prompt: "find new recipes",
      intent: "online",
    });
  });

  it("say what is still in the box", async () => {
    stubStart();
    renderAsk();
    type("half a thought");
    await follow("All jobs");
    expect(screen.getByTestId("curator-jobs-kept")).toHaveTextContent(
      "You typed “half a thought”.",
    );
    await follow(/^Plan dinners/);
    expect(box()).toHaveValue("half a thought");
  });

  it("send several lines as one ask, and a page's address to be read", () => {
    const find = { ...jobOf("find"), intent: "online" as const };
    expect(jobAsk(find, "soups:\n- lentil\n- bean")).toEqual({
      prompt: "soups: lentil, bean",
      intent: "online",
    });
    expect(jobAsk(find, "https://a.example/soup")).toEqual({
      prompt: "https://a.example/soup",
      intent: "any",
    });
    const have = { ...jobOf("have"), intent: "pantry" as const };
    expect(jobAsk(have, "something warm with noodles").prompt).toBe(
      "What can I make? something warm with noodles",
    );
    expect(jobAsk(have, "What can I make with noodles?").prompt).toBe(
      "What can I make with noodles?",
    );
  });
});

describe("an ask read from its words", () => {
  /* Roger, 2026-12-26: "assuming "find new recipes" wanted it from the site
   * and not online". */
  it.each([
    "find new recipes",
    "Find new recipes",
    "find new chicken recipes with rice",
    "new weeknight recipes with beans",
    "find new vegetarian recipes for two",
    "find new dinners for next week",
    "find me something new to cook",
    "new dinner ideas for this week",
    "find a pork braise I don't have yet",
  ])("looks online: %s", (words) => {
    expect(readAsk(words)?.intent).toBe("online");
  });

  it.each([
    ["which of my recipes use lime", "mine"],
    ["do I have a lasagna", "mine"],
    ["my newest recipes for dinner", "mine"],
    ["plan a new menu for new year's", "plan"],
    ["5 dinners for new year's week", "plan"],
    ["tag my new recipes", "organize"],
    ["I bought eggs", "pantry"],
    ["put the pernil on the shopping list", "shopping"],
  ])("leaves the rest where it was: %s", (words, intent) => {
    expect(readAsk(words)?.intent).toBe(intent);
  });

  it.each([
    "find recipes with lime",
    "recipes for a potluck",
    "find a new york cheesecake recipe",
    "three lentil soups",
  ])("asks when it could be either: %s", (words) => {
    expect(readAsk(words)).toBeUndefined();
  });

  it("is said under the box before it runs, with the other place one tap away", async () => {
    const sent = stubStart();
    renderAsk();
    type("find new chicken recipes with rice");
    expect(screen.getByTestId("curator-ask-reading")).toHaveTextContent(
      "I'll look online for new recipes.",
    );
    await press("Ask");
    expect(sent()[0]).toMatchObject({ intent: "online" });
    type("which of my recipes use lime");
    await follow("Find new ones online instead");
    expect(window.location.search).toBe("?job=find");
    expect(box()).toHaveValue("which of my recipes use lime");
  });

  it("reads a hand-off again when its kind is only the rules' guess", async () => {
    const sent = stubStart();
    const prompt = "find new chicken recipes with rice";
    expect(guessAsk(prompt)?.id).toBe("mine");
    renderAsk({
      at: "/curator?prompt=x",
      prompt,
      promptIntent: "mine",
    });
    await press("Ask");
    expect(sent()[0]).toMatchObject({ prompt, intent: "online" });
  });
});

describe("who answers", () => {
  const start = async (props: Parameters<typeof renderAsk>[0]) => {
    const sent = stubStart();
    const { unmount } = renderAsk({ at: "/curator?job=find", ...props });
    const line = screen.getByTestId("curator-who").textContent;
    type("three soups");
    await press("Ask");
    unmount();
    return { line, body: sent()[0] };
  };

  it("is Claude with the newer web tools where it is set up and nothing is saved", async () => {
    const { line, body } = await start({ models: [LOCAL, CLAUDE] });
    expect(line).toContain(
      "Answered by Claude Sonnet 5 through the API with the newer web tools",
    );
    expect(body).toMatchObject({ model: "claude", newerWebTools: true });
  });

  it("is what Settings says once it is saved", async () => {
    const { line, body } = await start({
      models: [LOCAL, CLAUDE],
      whoSetting: { model: "local", newerWebTools: false },
    });
    expect(line).toContain("Answered by qwen3.5:9b on this machine, free.");
    expect(body.model).toBe("local");
    expect(body.newerWebTools).toBeUndefined();
    expect(
      (
        await start({
          models: [LOCAL, CLAUDE],
          whoSetting: { model: "claude", newerWebTools: false },
        })
      ).body,
    ).not.toHaveProperty("newerWebTools");
  });

  it("is never another model when the one set isn't here", async () => {
    const { line, body } = await start({
      models: [LOCAL],
      whoSetting: { model: "claude", newerWebTools: true },
    });
    expect(line).toContain("Claude isn't set up on this editor");
    expect(body).toBeUndefined();
  });

  it("says so when it can't search the web", () => {
    stubStart();
    renderAsk({ at: "/curator?job=find", models: [LOCAL] });
    expect(screen.getByTestId("curator-no-search")).toHaveTextContent(
      "qwen3.5:9b can't search the web on this editor",
    );
    expect(screen.queryByTestId("curator-ready-asks")).toBeNull();
  });
});

describe("the ask", () => {
  /* The installed app keeps what's typed by its place in the history. */
  it("is kept at each job it is carried to, changed there or not", async () => {
    const held: Record<string, unknown> = {};
    const page = {
      read: () => held[window.location.search],
      write: (_name: string, value: unknown) => {
        held[window.location.search] = value;
      },
    };
    window.history.replaceState(null, "", "/curator?job=find");
    render(
      <PageKeeperContext value={{ page, window: page }}>
        <CuratorApp
          setup={{
            model: "Claude Sonnet 5 through the API",
            api: "anthropic",
            search: true,
            newerWebTools: false,
          }}
          people={2}
          maxPrompt={4_000}
          maxTurns={40}
        />
      </PageKeeperContext>,
    );
    type("something with leeks");
    await follow("Pick from my recipes instead");
    expect(box()).toHaveValue("something with leeks");
    expect(held["?job=mine"]).toMatchObject({ draft: "something with leeks" });
  });

  it("opens on an empty box, with no kind to pick", () => {
    stubStart();
    renderAsk();
    expect(box()).toHaveValue("");
    expect(screen.queryByRole("group", { name: /kind/i })).toBeNull();
    expect(screen.getByRole("button", { name: "Ask" })).toBeDisabled();
  });

  it("runs a ready ask with a tap, and writes nothing in the box", async () => {
    const sent = stubStart();
    renderAsk();
    fireEvent.change(box(), { target: { value: "half a thought" } });
    await press("5 dinners this week for 2");
    expect(sent()).toEqual([
      {
        prompt: "Plan 5 dinners this week for 2",
        intent: "plan",
        built: expect.objectContaining({ what: "week", count: 5, people: 2 }),
        hold: true,
      },
    ]);
    expect(pushed).toEqual(["/curator?run=01RUN"]);
    expect(box()).toHaveValue("half a thought");
  });

  it("asks one question back when the words don't say which kind", async () => {
    const sent = stubStart();
    renderAsk();
    fireEvent.change(box(), {
      target: { value: "things to make in a takoyaki pan" },
    });
    await press("Ask");
    expect(sent()).toEqual([]);
    const which = screen.getByTestId("curator-which");
    expect(which).toHaveTextContent(
      "You asked: things to make in a takoyaki pan",
    );
    expect(
      within(which).getByRole("heading", {
        name: "From your own recipes, or new ones online?",
      }),
    ).toHaveFocus();
    /* Back to the words, as they were. */
    await press("Change the words");
    expect(box()).toHaveValue("things to make in a takoyaki pan");
    expect(box()).toHaveFocus();
    await press("Ask");
    await press("New ones online");
    expect(sent()).toEqual([
      {
        prompt: "things to make in a takoyaki pan",
        intent: "online",
        hold: true,
      },
    ]);
  });

  it("asks nothing back for a hand-off that says its kind, until the words change", async () => {
    const sent = stubStart(false);
    renderAsk({
      at: "/curator?prompt=three%20lentil%20soups&intent=mine",
      prompt: "three lentil soups",
      promptIntent: "mine",
    });
    expect(box()).toHaveValue("three lentil soups");
    await press("Ask");
    expect(sent()).toEqual([
      { prompt: "three lentil soups", intent: "mine", hold: true },
    ]);
    /* Refused: said, and the words are still there. */
    expect(screen.getByRole("alert")).toHaveTextContent("Busy.");
    expect(box()).toHaveValue("three lentil soups");
    fireEvent.change(box(), { target: { value: "four lentil soups" } });
    await press("Ask");
    expect(screen.getByTestId("curator-which")).toBeInTheDocument();
  });
});

describe("the ready asks", () => {
  it("are ones the curator reads as the kind they run as, and can send as they are", () => {
    for (const { id, intent: kind } of JOBS) {
      for (const { words, prompt, intent, spec } of readyAsks(
        id,
        2,
        true,
        true,
      )) {
        expect(guessAsk(prompt)?.id, words).toBe(intent);
        /* A job's own asks are its kind. */
        if (kind) expect(intent, words).toBe(kind);
        if (!spec) continue;
        expect(checkBuilt(spec), words).toEqual(spec);
        /* "With beans" is a must the curator holds to. */
        expect(wishReads(spec, prompt).every(({ held }) => held)).toBe(true);
      }
    }
  });

  it("offer a week that uses up what's on hand only when something is (R15)", () => {
    const words = "5 dinners that use up what I have";
    const offered = (shelf: boolean) =>
      (["plan", "ask"] as const).map((job) =>
        readyAsks(job, 2, true, shelf).some((ask) => ask.words === words),
      );
    expect(offered(true)).toEqual([true, true]);
    expect(offered(false)).toEqual([false, false]);
  });

  it("offer no new recipes where nothing can search the web", () => {
    const rows = (search: boolean) =>
      readyAsks("ask", 1, search).map(({ words }) => words);
    expect(rows(true)).toEqual([
      "5 dinners this week for 1",
      "3 new weeknight recipes",
      "Dinner tonight from what I have",
      "One dinner for 8",
    ]);
    expect(rows(false)).not.toContain("3 new weeknight recipes");
    expect(readyAsks("find", 1, false)).toEqual([]);
  });
});
