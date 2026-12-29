// `/duplicates`' own code in the browser: the ticks a fold is sent with, what
// is said after a press, and that nothing is sent twice.
import { act, fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const foldTwins = vi.fn();
const undoTwinFold = vi.fn();
const answerTwins = vi.fn();
const refresh = vi.fn();
vi.mock("recipe-editor/controller/actions/recipeFold", () => ({
  foldTwins: (input: unknown) => foldTwins(input),
  undoTwinFold: (commit: unknown) => undoTwinFold(commit),
  answerTwins: (slugs: unknown, apart: unknown) => answerTwins(slugs, apart),
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));

const { FoldForm } =
  await import("../websites/recipe-website/editor/src/app/(editor)/duplicates/FoldForm");
const { ApartButton, UndoButton } =
  await import("../websites/recipe-website/editor/src/app/(editor)/duplicates/Buttons");
const { Said } =
  await import("../websites/recipe-website/editor/src/app/(editor)/duplicates/Said");

const said = () => screen.getByTestId("duplicates-said").textContent;
const press = async (name: string | RegExp) => {
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name }));
  });
};

function form() {
  render(
    <Said>
      <FoldForm
        keep={{ slug: "beans", name: "Beans" }}
        folded={{ slug: "best-beans", name: "Best Beans" }}
        takes={[
          { key: "photo", label: "Its photo", on: true },
          { key: "servings", label: "What it makes", on: false },
          { key: "tags", label: "Its other tag", tags: ["side"], on: true },
        ]}
        version="v1"
      />
    </Said>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  /* Radix's checkbox measures itself; jsdom has no ResizeObserver. */
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  window.scrollTo = vi.fn() as unknown as typeof window.scrollTo;
});

describe("the fold's form", () => {
  it("sends what is ticked, says what was done and reads the page again", async () => {
    foldTwins.mockResolvedValue({ ok: true, warnings: [] });
    form();
    expect(screen.getByRole("checkbox", { name: "Its photo" })).toBeChecked();
    fireEvent.click(screen.getByRole("checkbox", { name: "Its photo" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "What it makes" }));
    await press("Fold into Beans");
    expect(foldTwins).toHaveBeenCalledExactlyOnceWith({
      keep: "beans",
      fold: "best-beans",
      take: ["tags", "servings"],
      version: "v1",
    });
    expect(said()).toBe("Best Beans is folded into Beans.");
    expect(refresh).toHaveBeenCalledOnce();
  });

  it("waits while one is on its way, and says why one failed", async () => {
    let finish: (answer: object) => void = () => {};
    foldTwins.mockReturnValue(
      new Promise((resolve) => {
        finish = resolve;
      }),
    );
    form();
    await press("Fold into Beans");
    expect(said()).toBe("Working…");
    expect(
      screen.getByRole("button", { name: "Fold into Beans" }),
    ).toBeDisabled();
    await act(async () => finish({ error: "One of the two was changed." }));
    expect(said()).toBe("One of the two was changed.");
    expect(refresh).not.toHaveBeenCalled();

    foldTwins.mockRejectedValue(new Error("offline"));
    await press("Fold into Beans");
    expect(said()).toContain("Couldn’t reach the editor");
  });
});

describe("the other buttons", () => {
  it("names what Undo left as it was", async () => {
    undoTwinFold.mockResolvedValue({
      ok: true,
      folded: { slug: "best-beans", name: "Best Beans" },
      left: ["the plan Taco night", "the shopping list"],
    });
    render(
      <Said>
        <UndoButton commit="abc" folded="Best Beans" />
      </Said>,
    );
    await press("Undo: bring back Best Beans");
    expect(undoTwinFold).toHaveBeenCalledWith("abc");
    expect(said()).toBe(
      "Best Beans is back. You changed the plan Taco night and the shopping list since, so part of them may still be as the fold left it.",
    );
  });

  it("says that two are two, and takes it back", async () => {
    answerTwins.mockResolvedValue({ ok: true });
    render(
      <Said>
        <ApartButton slugs={["a", "b"]} names={["A", "B"]} apart />
        <ApartButton slugs={["a", "b"]} names={["A", "B"]} apart={false} />
      </Said>,
    );
    await press("Not the same: A and B");
    expect(answerTwins).toHaveBeenLastCalledWith(["a", "b"], true);
    expect(said()).toContain("A and B stay two recipes");
    await press("Ask again: A and B");
    expect(answerTwins).toHaveBeenLastCalledWith(["a", "b"], false);
  });
});
