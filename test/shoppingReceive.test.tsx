// A shopping list's link sent into the editor: the page that looks it over, and
// the add box it can be pasted in.
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { AddBox } from "../websites/recipe-website/common/components/ShoppingPage/parts";
import { ReceiveList } from "../websites/recipe-website/common/components/ShoppingPage/ReceiveList";
import type { ShoppingList } from "../websites/recipe-website/common/components/ShoppingPage/useShoppingList";
import {
  changeText,
  keptText,
} from "../websites/recipe-website/editor/src/outbox/words";
import { listHash } from "../websites/recipe-website/common/util/listLink";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn() }),
}));

const HASH = listHash({
  title: "Cabin",
  sections: [
    { name: "Produce", lines: ["4 lemons", "2 onions"] },
    { name: "Baking", lines: ["salt"] },
  ],
});

afterEach(() => {
  cleanup();
  window.localStorage.clear();
});

describe("/shopping/receive", () => {
  const add = vi.fn(async (_list: string, input: unknown) => ({
    added: (input as { items: string[] }).items.map((text) => ({
      id: text,
      text,
    })),
    items: [],
    changed: true,
  }));

  it("adds what is left ticked, once, to the list picked", async () => {
    add.mockClear();
    render(
      <ReceiveList
        hash={HASH}
        add={add as never}
        lists={[
          { id: "main", name: "Main list", main: true, items: 0, left: 0 },
          { id: "01party", name: "Party", items: 0, left: 0 },
        ]}
      />,
    );
    expect(screen.getByText(/3 lines from “Cabin”/)).toBeInTheDocument();
    fireEvent.click(screen.getByLabelText("2 onions"));
    fireEvent.change(screen.getByTestId("shopping-add-list"), {
      target: { value: "01party" },
    });
    fireEvent.click(
      screen.getByRole("button", { name: "Add 2 to the shopping list" }),
    );
    await screen.findByText(/2 items added to "Party"/);
    expect(add).toHaveBeenCalledExactlyOnceWith("01party", {
      items: ["4 lemons", "salt"],
    });
    expect(
      screen.getByRole("button", { name: "Add 0 to the shopping list" }),
    ).toBeDisabled();
  });

  it("says when the link was cut off, or held nothing", () => {
    render(
      <ReceiveList
        hash={HASH.slice(0, HASH.indexOf("&n="))}
        add={add as never}
      />,
    );
    expect(screen.getByRole("alert")).toHaveTextContent(/cut off/);
    cleanup();
    render(<ReceiveList hash="" add={add as never} />);
    expect(screen.getByRole("heading")).toHaveTextContent("No list here");
  });
});

describe("the add box", () => {
  it("turns a pasted link into its lines, to look over before Add", async () => {
    const add = vi.fn(async () => true);
    render(
      <AddBox list={{ add, working: false } as unknown as ShoppingList} />,
    );
    const box = screen.getByTestId("shopping-add") as HTMLTextAreaElement;
    fireEvent.change(box, {
      target: { value: `https://recipes.example.com/list#${HASH}` },
    });
    expect(box.value).toBe("4 lemons\n2 onions\nsalt");
    expect(screen.getByRole("status")).toHaveTextContent(
      "3 lines from “Cabin”. Press Add",
    );
    expect(add).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Add" }));
    await waitFor(() => expect(box.value).toBe(""));
    expect(add).toHaveBeenCalledWith({
      items: ["4 lemons", "2 onions", "salt"],
    });
    expect(screen.queryByRole("status")).toBe(null);
  });
});

describe("a list shared while the editor is out of reach", () => {
  const share = (url: string) => ({ kind: "share" as const, url });

  it("waits by its name, to be picked from and not imported", () => {
    const list = share(`https://recipes.example.com/list#${HASH}`);
    expect(changeText(list)).toBe("Shopping list “Cabin”");
    expect(keptText(list)).toMatch(/Pick what you need from it/);
    const page = share("https://cook.example/pie/");
    expect(changeText(page)).toBe("Import cook.example/pie");
    expect(keptText(page)).toMatch(/imported when you’re home/);
  });
});
