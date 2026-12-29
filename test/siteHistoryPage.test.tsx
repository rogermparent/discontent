// The history page a small site draws: before there is one, its rows, the
// panel that puts a version back, and the backup's own words.

import { fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { HistoryPageData } from "@discontent/cms/git/historyActions";
import {
  SiteHistoryPage,
  type SiteHistoryActions,
} from "@discontent/component-library/components/History/SiteHistoryPage";

const router = vi.hoisted(() => ({ push: vi.fn(), refresh: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));

const ok = async () => ({ ok: true }) as const;
let actions: { [K in keyof SiteHistoryActions]: ReturnType<typeof vi.fn> };

beforeEach(() => {
  router.push.mockReset();
  router.refresh.mockReset();
  actions = {
    start: vi.fn(ok),
    keepOutside: vi.fn(ok),
    putBack: vi.fn(ok),
    setBackup: vi.fn(ok),
    backUp: vi.fn(ok),
    stopBackup: vi.fn(ok),
  };
});

const draw = (data: HistoryPageData) =>
  render(
    <SiteHistoryPage
      data={data}
      things="pages"
      actions={actions as unknown as SiteHistoryActions}
    />,
  );

type List = Extract<HistoryPageData, { view: "list" }>;
const list = (state: List["state"], more: Partial<List> = {}): List => ({
  view: "list",
  state,
  history: { rows: [], more: false },
  done: false,
  ...more,
});

const change = { key: "name", label: "Name", before: ["A"], after: ["B"] };
const row = {
  commit: "c".repeat(40),
  at: Date.UTC(2026, 11, 24, 12),
  kind: "page",
  kindLabel: "Page",
  slug: "about",
  name: "About",
};

describe("the list", () => {
  it("offers to start a history, and says why it couldn't", async () => {
    actions.start.mockResolvedValue({ error: "No." });
    draw(list({ kept: false, outside: 0 }));
    expect(screen.queryByTestId("backup")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Keep history" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("No.");
  });

  it("puts back what a save replaced, never an address or something new", () => {
    draw(
      list(
        { kept: true, outside: 2 },
        {
          history: {
            more: true,
            rows: [
              { ...row, act: "changed", changes: [change] },
              { ...row, act: "deleted", changes: [] },
              {
                ...row,
                act: "renamed",
                changes: [{ ...change, key: "address" }],
              },
              { ...row, act: "added", changes: [] },
              { commit: row.commit, at: row.at, added: 5 },
            ].map((one, index) => ({ ...one, commit: `${index}` })),
          },
        },
      ),
    );
    const rows = screen.getAllByTestId("history-row");
    const link = (index: number) => within(rows[index]).queryByRole("link");
    expect(link(0)).toHaveTextContent(/^Put back: About/);
    expect(link(0)).toHaveAttribute(
      "href",
      "/history?version=0&item=page%2Fabout",
    );
    expect(link(1)).toHaveTextContent(/^Bring it back/);
    expect([link(2), link(3), link(4)]).toEqual([null, null, null]);
    expect(rows[4]).toHaveTextContent("5 things added");
    expect(
      screen.getByText(/2 files were changed outside/),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "Show older saves" }),
    ).toBeInTheDocument();
  });
});

describe("putting a version back", () => {
  const version = {
    commit: row.commit,
    kind: "page",
    slug: "about",
    at: row.at,
    kindLabel: "Page",
    name: "About",
    parts: [change, { ...change, key: "content", label: "Content" }],
    gone: false,
    base: "v1",
  };

  it("sends only the ticked parts, over the version it compared", async () => {
    draw({ view: "version", version });
    fireEvent.click(screen.getByRole("checkbox", { name: "Content" }));
    fireEvent.click(
      screen.getByRole("button", { name: "Put back 1 of 2 parts" }),
    );
    await vi.waitFor(() =>
      expect(router.push).toHaveBeenCalledWith("/history?done=1"),
    );
    expect(actions.putBack).toHaveBeenCalledWith({
      commit: row.commit,
      kind: "page",
      slug: "about",
      parts: ["name"],
      base: "v1",
    });
  });

  it("asks to compare again after another save", async () => {
    actions.putBack.mockResolvedValue({ changed: true });
    draw({ view: "version", version });
    fireEvent.click(screen.getByRole("button", { name: "Put it back" }));
    fireEvent.click(
      await screen.findByRole("button", { name: "Compare again" }),
    );
    expect(router.refresh).toHaveBeenCalled();
    expect(router.push).not.toHaveBeenCalled();
  });

  it("brings a deleted thing back whole", async () => {
    const { base: _, ...gone } = { ...version, gone: true };
    draw({ view: "version", version: gone });
    expect(screen.queryByRole("checkbox")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Put it back" }));
    await vi.waitFor(() => expect(actions.putBack).toHaveBeenCalled());
    expect(actions.putBack.mock.calls[0][0]).not.toHaveProperty("base");
  });
});

describe("the backup", () => {
  it("names a place, and shows why it was refused", async () => {
    actions.setBackup.mockResolvedValue({ error: "Anyone can read that." });
    draw(list({ kept: true, outside: 0 }));
    expect(screen.getByRole("button", { name: "Back up here" })).toBeDisabled();
    fireEvent.change(screen.getByLabelText("Where the copy goes"), {
      target: { value: "/mnt/copy" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Back up here" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Anyone can read",
    );
    expect(actions.setBackup).toHaveBeenCalledWith("/mnt/copy");
  });

  it.each([
    [{ waiting: 0 }, "Everything is backed up."],
    [{ waiting: 1 }, "1 save not backed up yet."],
    [{ waiting: 3, problem: "It is off." }, "didn't get there. It is off."],
    [{ waiting: 0, sameDisk: true }, "same disk as the site"],
  ])("says %o", (backup, words) => {
    draw(
      list({
        kept: true,
        outside: 0,
        backup: { address: "/mnt/copy", sameDisk: false, ...backup },
      }),
    );
    expect(screen.getByTestId("backup")).toHaveTextContent(words);
    expect(screen.getByTestId("backup")).toHaveTextContent("To /mnt/copy");
  });
});
