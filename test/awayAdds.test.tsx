// What the buttons do with the editor out of reach (`docs/away-changes.md`):
// the recipe page's own controls keep the change, the bar and `/outbox` say
// what waits, and it goes by itself once the editor answers.

import { IDBFactory } from "fake-indexeddb";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import type { ReactNode } from "react";

const path = vi.hoisted(() => ({ value: "/recipe/pie" }));
const refresh = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({
  usePathname: () => path.value,
  useRouter: () => ({ refresh }),
  useSearchParams: () => new URLSearchParams(),
}));
const logCooked = vi.hoisted(() => vi.fn());
const logWithPhoto = vi.hoisted(() => vi.fn());
vi.mock("recipe-editor/controller/actions/cooked", () => ({
  logCooked: logWithPhoto,
}));
vi.mock("recipe-editor/controller/actions/cookedOnce", () => ({
  logCookedOnce: logCooked,
}));

import { GroupPicker } from "recipe-website-common/components/GroupPicker";
import {
  AddLinesToList,
  AddRecipeToList,
} from "recipe-website-common/components/ShoppingPage/AddToShopping";
import { CookedLog } from "../websites/recipe-website/editor/src/cooked/MadeIt";
import { askBeforeLeaving } from "../websites/recipe-website/editor/src/outbox/leave";
import { OutboxBar } from "../websites/recipe-website/editor/src/outbox/OutboxBar";
import { OutboxProvider } from "../websites/recipe-website/editor/src/outbox/OutboxProvider";
import { OutboxView } from "../websites/recipe-website/editor/src/outbox/OutboxView";
import {
  readOutbox,
  updateOutbox,
} from "../websites/recipe-website/editor/src/outbox/store";

/** The editor: whether it answers, and what it says to each change. */
const editor = {
  there: false,
  answer: (_change: { kind: string }): object => ({ state: "done", said: "" }),
};
const posts: { id: string; change: { kind: string } }[][] = [];

beforeEach(() => {
  vi.stubGlobal("indexedDB", new IDBFactory());
  localStorage.clear();
  path.value = "/recipe/pie";
  editor.there = false;
  posts.length = 0;
  refresh.mockReset();
  logCooked.mockReset().mockResolvedValue({ ok: true });
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    if (!editor.there) throw new TypeError("Failed to fetch");
    if (url === "/api/version") return Response.json({ build: "b" });
    const { changes } = JSON.parse(init!.body as string);
    posts.push(changes);
    return Response.json({
      results: changes.map(
        ({ id, change }: { id: string; change: { kind: string } }) => ({
          id,
          ...editor.answer(change),
        }),
      ),
    });
  });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const show = (children: ReactNode, owner: string | null = "me") =>
  render(
    <OutboxProvider owner={owner}>
      {children}
      <OutboxBar />
    </OutboxProvider>,
  );
/** Home again: the app is told the network is back. */
async function goHome(answer = editor.answer) {
  editor.there = true;
  editor.answer = answer;
  await act(async () => void window.dispatchEvent(new Event("online")));
}
const kinds = async () =>
  (await readOutbox()).waiting.map(({ change }) => change.kind);

const WEEK = { slug: "week", name: "Week", itemCount: 2, hasRecipe: false };

describe("the recipe page's controls", () => {
  it("keep a recipe for the list, and send it once home", async () => {
    const add = vi.fn();
    show(<AddRecipeToList recipe="pie" name="Pie" scale="2" add={add} />);
    fireEvent.click(screen.getByRole("button", { name: /Add ×2 to list/ }));
    expect(await screen.findByTestId("shopping-add-result")).toHaveTextContent(
      "Kept on this device. It goes on Main list when you’re home.",
    );
    expect(add).not.toHaveBeenCalled();
    await waitFor(() =>
      expect(screen.getByTestId("outbox-bar")).toHaveTextContent(
        "1 change waiting. It goes when you’re home.",
      ),
    );
    expect((await readOutbox()).waiting).toMatchObject([
      {
        owner: "me",
        change: { kind: "list", list: "main", recipe: "pie", scale: "2" },
      },
    ]);

    await goHome(() => ({ state: "done", said: "Pie is on Main list." }));
    await waitFor(() =>
      expect(screen.getByTestId("outbox-bar")).toHaveTextContent(
        "1 change sent.",
      ),
    );
    expect(await kinds()).toEqual([]);
    await waitFor(() => expect(refresh).toHaveBeenCalled());
    fireEvent.click(screen.getByRole("button", { name: "Dismiss" }));
    expect(screen.queryByTestId("outbox-bar")).toBeNull();
  });

  it("keep what a party needs bought, as the lines themselves", async () => {
    const add = vi.fn();
    const items = ["2 bottles gin", "12 limes"];
    show(
      <AddLinesToList
        items={items}
        label="Add 2 to the shopping list"
        name="Drinks for a party"
        add={add}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: /Add 2/ }));
    expect(await screen.findByTestId("shopping-add-result")).toHaveTextContent(
      "Kept on this device. It goes on Main list when you’re home.",
    );
    expect(add).not.toHaveBeenCalled();
    expect((await readOutbox()).waiting).toMatchObject([
      { change: { kind: "list", items, name: "Drinks for a party" } },
    ]);
  });

  it("send at home as ever, under an id of the device's", async () => {
    editor.there = true;
    const add = vi.fn(async () => ({ added: [{}], items: [], changed: true }));
    show(<AddRecipeToList recipe="pie" name="Pie" add={add as never} />);
    fireEvent.click(screen.getByRole("button", { name: /Add to list/ }));
    expect(await screen.findByTestId("shopping-add-result")).toHaveTextContent(
      "1 item added",
    );
    expect(add).toHaveBeenCalledWith(
      "main",
      { recipe: "pie" },
      expect.stringMatching(/^[0-9a-z]{26}$/),
    );
    expect(await kinds()).toEqual([]);
  });

  it("keep one whose answer never came, under the id it was sent with", async () => {
    editor.there = true;
    const add = vi.fn((..._args: unknown[]) =>
      Promise.reject(new TypeError("Failed to fetch")),
    );
    show(<AddRecipeToList recipe="pie" name="Pie" add={add as never} />);
    fireEvent.click(screen.getByRole("button", { name: /Add to list/ }));
    await screen.findByText(/Kept on this device/);
    const [kept] = (await readOutbox()).waiting;
    expect(kept.id).toBe(add.mock.calls[0][2]);
  });

  it("keep a recipe for a plan", async () => {
    const add = vi.fn();
    show(<GroupPicker recipe="pie" name="Pie" groups={[WEEK]} add={add} />);
    fireEvent.click(await screen.findByTestId("group-picker-trigger"));
    fireEvent.click(await screen.findByTestId("group-picker-row"));
    expect(await screen.findByTestId("group-picker-result")).toHaveTextContent(
      "Kept on this device. It goes in Week when you’re home.",
    );
    expect(add).not.toHaveBeenCalled();
    expect(await kinds()).toEqual(["plan"]);
  });

  it("keep a dish made, with its note and how long it took", async () => {
    show(<CookedLog recipe="pie" name="Pie" entries={[]} />);
    fireEvent.click(screen.getByRole("button", { name: "Made it" }));
    fireEvent.change(screen.getByLabelText(/Day you made it/), {
      target: { value: "2026-12-24" },
    });
    fireEvent.change(screen.getByLabelText(/Note for next time/), {
      target: { value: "Less sugar" },
    });
    fireEvent.change(screen.getByLabelText("Minutes"), {
      target: { value: "45" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await screen.findByText(
      "Kept on this device. It’s logged when you’re home.",
    );
    expect(logCooked).not.toHaveBeenCalled();
    expect((await readOutbox()).waiting[0].change).toEqual({
      kind: "made",
      recipe: "pie",
      name: "Pie",
      date: "2026-12-24",
      note: "Less sugar",
      minutes: 45,
    });
  });

  it("send a dish made with a photo to the editor alone, and keep the words without it", async () => {
    URL.createObjectURL = () => "blob:picked";
    logWithPhoto.mockRejectedValue(new Error("offline"));
    show(<CookedLog recipe="pie" name="Pie" entries={[]} />);
    fireEvent.click(screen.getByRole("button", { name: "Made it" }));
    fireEvent.change(screen.getByLabelText(/Note for next time/), {
      target: { value: "Less sugar" },
    });
    fireEvent.change(screen.getByLabelText("Add a photo"), {
      target: { files: [new File(["x"], "pie.jpg", { type: "image/jpeg" })] },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect((await screen.findByRole("alert")).textContent).toContain(
      "a photo can't wait on this device",
    );
    expect(logWithPhoto.mock.calls[0][2]).toBeInstanceOf(FormData);
    expect(await kinds()).toEqual([]);

    fireEvent.click(screen.getByRole("button", { name: "Take it off" }));
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await screen.findByText(
      "Kept on this device. It’s logged when you’re home.",
    );
    expect((await readOutbox()).waiting[0].change).toMatchObject({
      kind: "made",
      note: "Less sugar",
    });
  });

  it("say so when this browser can't keep it", async () => {
    vi.stubGlobal("indexedDB", {
      open: () => {
        throw new Error("refused");
      },
    });
    show(<AddRecipeToList recipe="pie" name="Pie" add={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: /Add to list/ }));
    expect(await screen.findByTestId("shopping-add-result")).toHaveTextContent(
      "Couldn't reach the editor",
    );
  });
});

describe("what waits", () => {
  const wait = () =>
    updateOutbox(() => ({
      keep: [
        {
          id: "a",
          at: Date.UTC(2026, 11, 24, 18),
          owner: "me",
          change: {
            kind: "made",
            recipe: "pie",
            name: "Pie",
            date: "2026-12-24",
            note: "Less sugar",
          },
        },
        {
          id: "b",
          at: Date.UTC(2026, 11, 24, 19),
          change: { kind: "share", text: "See https://www.cook.example/pie/" },
        },
      ],
    }));

  it("is listed, and can be removed", async () => {
    path.value = "/outbox";
    await wait();
    show(<OutboxView />);
    const rows = await screen.findAllByTestId("outbox-waiting");
    expect(rows[0]).toHaveTextContent("Made Pie, Dec 24, 2026");
    expect(rows[0]).toHaveTextContent("Less sugar");
    expect(rows[1]).toHaveTextContent("Import cook.example/pie");
    expect(screen.queryByTestId("outbox-bar")).toBeNull();
    fireEvent.click(within(rows[0]).getByRole("button", { name: /Remove/ }));
    await waitFor(async () => expect(await kinds()).toEqual(["share"]));
  });

  it("stays with why when it can't be made, and can be tried again", async () => {
    path.value = "/outbox";
    await wait();
    show(<OutboxView />);
    await screen.findAllByTestId("outbox-waiting");
    await goHome(({ kind }) =>
      kind === "made"
        ? { state: "refused", why: "The recipe has been deleted." }
        : { state: "refused", why: "There is no link in it to import." },
    );
    await screen.findByText("The recipe has been deleted.");
    expect(screen.getByText("Less sugar")).toBeVisible();
    expect(screen.getByRole("link", { name: "Open it" })).toHaveAttribute(
      "href",
      expect.stringContaining("/new-recipe?import="),
    );
    editor.answer = () => ({ state: "done", said: "Pie is logged." });
    fireEvent.click(screen.getByRole("button", { name: /Try again/ }));
    expect(await screen.findByTestId("outbox-sent")).toHaveTextContent(
      "Pie is logged.",
    );
    expect(await kinds()).toEqual(["share"]);
  });

  it("goes as soon as the app is opened at home", async () => {
    await wait();
    editor.there = true;
    editor.answer = () => ({ state: "done", said: "Done" });
    show(null);
    await waitFor(() => expect(posts).toHaveLength(1));
    /* One nobody owned is the signed-in account's by then. */
    expect(posts[0].map(({ id }) => id)).toEqual(["a", "b"]);
  });

  it("asks a guest to sign in, and sends nothing", async () => {
    await wait();
    editor.there = true;
    show(null, null);
    await waitFor(() =>
      expect(screen.getByTestId("outbox-bar")).toHaveTextContent(
        "2 changes waiting. Sign in to send them.",
      ),
    );
    expect(posts).toEqual([]);
  });

  it("is sent, or shown, before signing out", async () => {
    await wait();
    show(null);
    await screen.findByTestId("outbox-bar");
    const leaving = askBeforeLeaving();
    const dialog = await screen.findByTestId("outbox-leave");
    expect(dialog).toHaveTextContent("2 changes not sent");
    expect(dialog).toHaveTextContent("Made Pie, Dec 24, 2026");
    fireEvent.click(
      within(dialog).getByRole("button", { name: "Stay signed in" }),
    );
    expect(await leaving).toBe(false);
    expect(await kinds()).toHaveLength(2);

    editor.there = true;
    editor.answer = () => ({ state: "done", said: "Done" });
    expect(await askBeforeLeaving()).toBe(true);
    expect(await kinds()).toEqual([]);
  });
});
