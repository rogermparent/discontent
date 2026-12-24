import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";

/*
 * 71h (65 e08): "Later" in One at a time is remembered between visits. What
 * a walk put off waits for the end of the next one, by run and call, since
 * two runs can hold calls of one id; opened by name it shows; and a mark goes
 * once its change is no longer waiting.
 */

vi.mock("next/link", () => ({
  default: ({ href, children }: { href: string; children: unknown }) => (
    <a href={href}>{children as never}</a>
  ),
}));

globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
} as unknown as typeof ResizeObserver;

const { OneAtATime } =
  await import("../websites/recipe-website/editor/src/curator/OneAtATime");
const { LATER_STORAGE_KEY, heldKey, readLater, rememberLater } =
  await import("../websites/recipe-website/editor/src/curator/laterStore");
type WaitingLine =
  import("../websites/recipe-website/editor/controller/agent/waiting").WaitingLine;

const OLD = "01KC0000000000000000000001";
const NEW = "01KC0000000000000000000002";

function line(run: string, at: number, names: string[]): WaitingLine {
  return {
    key: `${run}:0`,
    run,
    job: run,
    ask: `ask of ${run}`,
    at,
    live: false,
    items: names.map((name, index) => ({
      /* Each run numbers its own calls, so both hold a "call_plan_1". */
      call: {
        id: `call_plan_${index + 1}`,
        job: run,
        tool: "recipe_import",
        phrase: `Import ${name}`,
        input: {},
        held: {},
        state: "pending",
      },
      kind: "import",
      name,
    })),
  } as WaitingLine;
}

const LINES = [line(NEW, 2, ["Stew"]), line(OLD, 1, ["Shrimp", "Tacos"])];

function walk(lines = LINES, startAt?: string) {
  const decide = vi.fn(async () => undefined);
  const view = render(
    <OneAtATime
      lines={lines}
      open
      onOpenChange={() => {}}
      decide={decide}
      {...(startAt ? { startAt } : {})}
    />,
  );
  return { decide, ...view };
}

/** Opened as the page opens it: mounted closed, then open. */
function visit(lines = LINES, startAt?: string) {
  const props = { lines, onOpenChange() {}, decide: async () => undefined };
  const view = render(<OneAtATime {...props} open={false} />);
  view.rerender(
    <OneAtATime {...props} open {...(startAt ? { startAt } : {})} />,
  );
  return view;
}

const status = () => screen.getByTestId("curator-walk-status").textContent;
const shown = () =>
  screen.getByRole("heading", { level: 2, name: /^(Shrimp|Tacos|Stew)$/ })
    .textContent;
const later = () =>
  fireEvent.click(screen.getByRole("button", { name: /^Later: / }));

beforeEach(() => window.localStorage.clear());
afterEach(() => window.localStorage.clear());

describe("Later is remembered between visits (71h)", () => {
  it("keeps what was put off for the end of the next walk", () => {
    const first = visit();
    expect(shown()).toBe("Shrimp");
    later();
    expect(status()).toBe("Decision 1 of 2 · 1 for later");
    first.unmount();

    const second = visit();
    /* The other run's call of the same id is still ahead. */
    expect(shown()).toBe("Tacos");
    expect(status()).toBe("Decision 1 of 2 · 1 for later");
    later();
    expect(shown()).toBe("Stew");
    later();
    expect(screen.getByTestId("curator-walk-done").textContent).toContain(
      "Only the later ones left",
    );
    second.unmount();

    visit();
    fireEvent.click(
      screen.getByRole("button", { name: "Go through the later ones" }),
    );
    expect(status()).toBe("Decision 1 of 3");
  });

  it("shows a put-off change when it is the one opened", () => {
    const [stew, shrimp] = [LINES[0].items[0], LINES[1].items[0]];
    rememberLater(heldKey(shrimp), new Set([heldKey(shrimp)]));
    visit(LINES, heldKey(shrimp));
    expect(shown()).toBe("Shrimp");
    expect(status()).toBe("Decision 1 of 3");
    expect(heldKey(stew)).not.toBe(heldKey(shrimp));
  });

  it("drops the marks of changes no longer waiting", () => {
    rememberLater("gone:call_plan_1", new Set(["gone:call_plan_1"]));
    visit();
    later();
    expect([...readLater()]).toEqual([`${OLD}:call_plan_1`]);
  });

  it("reads anything else stored there as nothing put off", () => {
    for (const raw of ["{", "null", '{"a":1}']) {
      window.localStorage.setItem(LATER_STORAGE_KEY, raw);
      expect(readLater().size).toBe(0);
    }
  });
});

describe("two runs whose calls share an id", () => {
  it("decides one and still shows the other", async () => {
    const { decide } = walk([line(NEW, 2, ["Stew"]), line(OLD, 1, ["Shrimp"])]);
    fireEvent.click(screen.getByRole("button", { name: /^Skip Shrimp/ }));
    expect(await screen.findByRole("heading", { name: "Stew" })).toBeTruthy();
    expect(decide).toHaveBeenCalledWith(OLD, [
      { call: "call_plan_1", apply: false },
    ]);
  });
});
