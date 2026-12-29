import { afterEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";

/*
 * 46d: a run asks `POST /api/agent` for `newerWebTools: true` only when
 * Claude runs it on a model that has them. On and off is Settings › Tools'
 * since 2026-12-26 (on where nothing is saved), never the ask's. `fetch` is
 * stubbed: no editor, no model.
 */

const pushed = vi.hoisted(() => [] as string[]);

vi.mock("next/link", () => ({
  default: ({ href, children }: { href: string; children: unknown }) => (
    <a href={href}>{children as never}</a>
  ),
}));
vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams("job=ask"),
  useRouter: () => ({
    push: (href: string) => pushed.push(href),
    replace: (href: string) => pushed.push(href),
    refresh: () => {},
  }),
}));

const { CuratorApp } =
  await import("../websites/recipe-website/editor/src/curator/CuratorApp");

afterEach(() => {
  vi.unstubAllGlobals();
  pushed.length = 0;
});

function stubStart() {
  const fetchMock = vi.fn(async (_input: string | URL, _init?: RequestInit) =>
    Response.json({ job: "01RUN", status: "running" }, { status: 202 }),
  );
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

function renderApp(
  api: "anthropic" | "local",
  newerWebTools = true,
  saved?: boolean,
) {
  return render(
    <CuratorApp
      setup={{
        model:
          api === "anthropic"
            ? "Claude Sonnet 5 through the API"
            : "qwen3:8b on this machine",
        api,
        search: api === "anthropic",
        newerWebTools: api === "anthropic" && newerWebTools,
      }}
      {...(saved === undefined
        ? {}
        : { whoSetting: { model: "claude" as const, newerWebTools: saved } })}
      maxPrompt={4_000}
      maxTurns={40}
    />,
  );
}

async function ask(text: string) {
  fireEvent.change(
    screen.getByLabelText("What are you after?", { exact: true }),
    { target: { value: text } },
  );
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "Ask" }));
  });
}

/* 65e: the landing also reads `/api/agent/waiting`; only the starts count. */
function starts(fetchMock: ReturnType<typeof stubStart>) {
  return fetchMock.mock.calls.filter(([input]) => input === "/api/agent");
}

function sentBody(fetchMock: ReturnType<typeof stubStart>, index = 0) {
  const init = starts(fetchMock)[index][1];
  return JSON.parse(String(init?.body));
}

const body = async () => {
  const fetchMock = stubStart();
  await ask("find a new braise online");
  expect(starts(fetchMock)).toHaveLength(1);
  return sentBody(fetchMock);
};

const PLAIN = {
  prompt: "find a new braise online",
  /* 51d (Dd3): no pick, so the guess: `auto`. */
  intent: "auto",
  /* 48b: the page's runs hold their writes for review. */
  hold: true,
};

describe("the newer web tools (46d)", () => {
  it("go with a Claude run, and the line under the box says so", async () => {
    renderApp("anthropic");
    expect(screen.getByTestId("curator-who")).toHaveTextContent(
      "Answered by Claude Sonnet 5 through the API with the newer web tools.",
    );
    expect(screen.queryByRole("checkbox")).toBeNull();
    expect(await body()).toEqual({ ...PLAIN, newerWebTools: true });
    expect(pushed).toEqual(["/curator?run=01RUN"]);
  });

  it("stay off once Settings has them off", async () => {
    renderApp("anthropic", true, false);
    expect(await body()).toEqual(PLAIN);
  });

  it("are not sent for a Claude model without them (a Haiku)", async () => {
    renderApp("anthropic", false, true);
    expect(await body()).toEqual(PLAIN);
  });

  it("are never sent for a local model", async () => {
    renderApp("local");
    expect(await body()).toEqual(PLAIN);
  });
});
