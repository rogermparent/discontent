import { afterEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, within } from "@testing-library/react";

/*
 * "Just ask": `/curator`'s ask is one empty box. A tap never writes in it —
 * a ready ask runs as it is — and an ask whose words don't say which kind it
 * is gets one question back. `fetch` is stubbed: no editor, no model.
 */

const pushed = vi.hoisted(() => [] as string[]);

vi.mock("next/link", () => ({
  default: ({ href, children }: { href: string; children: unknown }) => (
    <a href={href}>{children as never}</a>
  ),
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({
    push: (href: string) => pushed.push(href),
    replace: (href: string) => pushed.push(href),
    refresh: () => {},
  }),
}));

const { CuratorApp } =
  await import("../websites/recipe-website/editor/src/curator/CuratorApp");
const { readyAsks } =
  await import("../websites/recipe-website/editor/src/curator/ReadyAsks");
const { composeAsk, checkBuilt } =
  await import("../websites/recipe-website/editor/controller/agent/askComposer");
const { guessAsk } =
  await import("../websites/recipe-website/editor/controller/agent/intents/guess");

afterEach(() => {
  vi.unstubAllGlobals();
  pushed.length = 0;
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

function renderAsk(props: { prompt?: string; promptIntent?: "mine" } = {}) {
  return render(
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
      {...props}
    />,
  );
}

const box = () => screen.getByLabelText("What are you after?");
const press = (name: string) =>
  act(async () => {
    fireEvent.click(screen.getByRole("button", { name }));
  });

describe("the ask", () => {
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
    renderAsk({ prompt: "three lentil soups", promptIntent: "mine" });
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
    for (const { words, spec } of readyAsks(2, true, true)) {
      const { prompt, intent } = composeAsk(spec);
      expect(guessAsk(prompt)?.id, words).toBe(intent);
      expect(checkBuilt(spec), words).toEqual(spec);
    }
  });

  it("offer a week that uses up what's on hand only when something is (R15)", () => {
    const words = "5 dinners that use up what I have";
    expect(readyAsks(2, true, true).map((ask) => ask.words)).toContain(words);
    expect(readyAsks(2, true).map((ask) => ask.words)).not.toContain(words);
  });

  it("offer no new recipes where nothing can search the web", () => {
    expect(readyAsks(1, true).map(({ words }) => words)).toEqual([
      "5 dinners this week for 1",
      "3 new weeknight recipes",
      "Dinner tonight from what I have",
      "One dinner for 8",
    ]);
    expect(readyAsks(1, false).map(({ words }) => words)).not.toContain(
      "3 new weeknight recipes",
    );
  });
});
