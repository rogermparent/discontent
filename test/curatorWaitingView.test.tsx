import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";

/*
 * A held call's id repeats from run to run (`call_plan_6` is a plan's sixth
 * call in each), so "Waiting on you" goes by the run's job and the call: a
 * tick or a decision on one run's row leaves the other's alone. The editor
 * is a stubbed `fetch`.
 */

vi.mock("next/link", () => ({
  default: ({ href, children }: { href: string; children: unknown }) => (
    <a href={href}>{children as never}</a>
  ),
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: () => {} }),
  usePathname: () => "/curator",
  useSearchParams: () => new URLSearchParams(),
}));

const { WaitingView } =
  await import("../websites/recipe-website/editor/src/curator/WaitingView");
type CuratorWaiting =
  import("../websites/recipe-website/editor/controller/agent/waiting").CuratorWaiting;

const NOW = Date.UTC(2026, 11, 24, 12);
const RUNS = ["01KC0000000000000000000001", "01KC0000000000000000000002"];
const NAMES = ["Apple Pie", "Plum Tart"];

const waiting = (runs: readonly string[]): CuratorWaiting => ({
  lines: runs.map((run) => {
    const name = NAMES[RUNS.indexOf(run)];
    return {
      key: `${run}:1`,
      run,
      job: run,
      ask: `find ${name}`,
      at: NOW - 60_000,
      live: false,
      items: [
        {
          kind: "import",
          name,
          url: `https://example.com/${run}`,
          call: {
            id: "call_plan_6",
            job: run,
            tool: "recipe_import",
            phrase: `Import ${name}`,
            input: { url: `https://example.com/${run}` },
            held: { url: `https://example.com/${run}`, name },
            state: "pending",
          },
        },
      ],
    };
  }),
  pending: runs.length,
  working: [],
  done: [],
  scanned: runs.length,
  at: NOW,
});

let left: string[];
let posted: { url: string; body: unknown }[];

beforeEach(() => {
  left = [...RUNS];
  posted = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      if (init?.method === "POST") {
        posted.push({ url, body: JSON.parse(String(init.body)) });
        left = left.filter((run) => !url.includes(run));
        return Response.json({ calls: [] });
      }
      return Response.json(waiting(left));
    }),
  );
});
afterEach(() => vi.unstubAllGlobals());

it("ticks and sends one run's row, not another run's with the same call id", async () => {
  render(<WaitingView />);
  const pie = await screen.findByRole("checkbox", { name: "Tick Apple Pie" });
  const tart = screen.getByRole("checkbox", { name: "Tick Plum Tart" });
  expect(pie.getAttribute("aria-checked")).toBe("true");
  expect(tart.getAttribute("aria-checked")).toBe("true");

  fireEvent.click(tart);
  expect(tart.getAttribute("aria-checked")).toBe("false");
  expect(pie.getAttribute("aria-checked")).toBe("true");

  const rows = screen.getAllByTestId("curator-waiting-row");
  expect(new Set(rows.map((row) => row.dataset.held)).size).toBe(2);
  fireEvent.click(
    screen.getByRole("button", { name: /^Import 1\b|Import \(1/ }),
  );
  await waitFor(() => expect(posted).toHaveLength(1));
  expect(posted[0].url).toContain(RUNS[0]);
  await waitFor(() =>
    expect(
      screen.queryByRole("checkbox", { name: "Tick Apple Pie" }),
    ).toBeNull(),
  );
  const [row] = screen.getAllByTestId("curator-waiting-row");
  expect(within(row).getByText(/Plum Tart/)).toBeTruthy();
});
