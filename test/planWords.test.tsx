// "Another batch" on a plan that has the recipe (R41), and an address for a
// plan whose name another one has (R42), in the picker, the "Make a plan"
// window and the plan form.

import { afterEach, describe, expect, it, vi } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { GroupPicker } from "recipe-website-common/components/GroupPicker";
import { FreeAddress } from "recipe-website-common/components/Form/Group/FreeAddress";
import {
  SelectBar,
  type SelectToGroup,
} from "recipe-website-common/components/SearchForm/SearchSelect";
import type { GroupFormState } from "recipe-website-common/controller/groupFormState";
import { AwayAddsContext } from "recipe-website-common/context/AwayAddsContext";

vi.mock("next/navigation", () => ({
  usePathname: () => "/search",
  useRouter: () => ({ refresh: () => {} }),
  useSearchParams: () => new URLSearchParams(),
}));

afterEach(cleanup);

const group = (slug: string, name: string, hasRecipe = false) => ({
  slug,
  name,
  itemCount: 2,
  hasRecipe,
});

describe("Add another batch", () => {
  const groups = [group("week", "Week"), group("feast", "Feast", true)];
  const open = async () => {
    fireEvent.click(await screen.findByTestId("group-picker-trigger"));
    return screen.findAllByTestId("group-picker-row");
  };

  it("is under the plan that has the recipe, and says what it did", async () => {
    const add = vi.fn(async (slug: string) => ({
      ok: true as const,
      slug,
      name: "Feast",
    }));
    render(<GroupPicker recipe="pie" groups={groups} add={add} />);
    expect(await screen.findByTestId("group-picker-trigger")).toHaveTextContent(
      "Add to plan",
    );
    await open();
    fireEvent.click(
      screen.getByRole("button", { name: "Add another batch to Feast" }),
    );
    expect(await screen.findByTestId("group-picker-result")).toHaveTextContent(
      "Added another batch to Feast · Open",
    );
    expect(add).toHaveBeenCalledExactlyOnceWith("feast", "pie");
  });

  it("offers one at once for a plan just added to", async () => {
    const add = async (slug: string) => ({
      ok: true as const,
      slug,
      name: "Week",
    });
    render(<GroupPicker recipe="pie" groups={groups} add={add} />);
    const [week] = await open();
    fireEvent.click(week);
    expect(await screen.findByTestId("group-picker-result")).toHaveTextContent(
      "Added to Week",
    );
    await open();
    expect(screen.getAllByTestId("group-picker-again")).toHaveLength(2);
  });

  it("is never kept for later: twice sent, it would be two", async () => {
    const through = vi.fn();
    const add = vi.fn(() => Promise.reject(new TypeError("Failed to fetch")));
    const { rerender } = render(
      <AwayAddsContext value={{ away: false, through }}>
        <GroupPicker recipe="pie" groups={groups} add={add} />
      </AwayAddsContext>,
    );
    await open();
    fireEvent.click(screen.getByTestId("group-picker-again"));
    expect(await screen.findByTestId("group-picker-result")).toHaveTextContent(
      "Couldn't reach the editor.",
    );
    expect(through).not.toHaveBeenCalled();
    rerender(
      <AwayAddsContext value={{ away: true, through }}>
        <GroupPicker recipe="pie" groups={groups} add={add} />
      </AwayAddsContext>,
    );
    expect(screen.queryByTestId("group-picker-again")).toBeNull();
  });
});

describe("Make a plan", () => {
  async function openDialog(
    name: string,
    answer: GroupFormState = { message: "", errors: {} },
  ) {
    const create = vi.fn(async (_state: unknown, _data: FormData) => answer);
    const select = {
      groups: [group("linzer", "Linzer"), group("linzer-2", "Linzer")],
      create,
      addMany: vi.fn(),
      reread: {},
    } as unknown as SelectToGroup;
    render(
      <SelectBar
        select={select}
        slugs={["pie"]}
        setSlugs={() => {}}
        onPage={() => ["pie"]}
        results={["pie"]}
        settled
        names={new Map([["pie", "Pie"]])}
        defaultName={name}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Make a plan" }));
    const dialog = within(await screen.findByRole("dialog"));
    return { dialog, create };
  }
  const address = "Page address";
  const hint = "make-group-slug-hint";

  it("asks for no address while the name's is free", async () => {
    const { dialog, create } = await openDialog("Pies");
    expect(dialog.queryByLabelText(address)).toBeNull();
    expect(dialog.getByTestId(hint)).toHaveTextContent(
      "The plan's page: /group/pies",
    );
    fireEvent.click(dialog.getByRole("button", { name: "Create" }));
    await vi.waitFor(() => expect(create).toHaveBeenCalled());
    expect(create.mock.calls[0][1].get("slug")).toBeNull();
  });

  it("fills in a free one when a plan has it, following the name", async () => {
    const { dialog, create } = await openDialog("Linzer");
    expect(dialog.getByLabelText(address)).toHaveValue("linzer-3");
    expect(dialog.getByTestId(hint)).toHaveTextContent(
      "You already have a plan at /group/linzer, so this one goes to /group/linzer-3.",
    );
    fireEvent.change(dialog.getByLabelText("Name"), {
      target: { value: "Linzers" },
    });
    expect(dialog.queryByLabelText(address)).toBeNull();
    fireEvent.change(dialog.getByLabelText("Name"), {
      target: { value: "Linzer" },
    });
    fireEvent.click(dialog.getByRole("button", { name: "Create" }));
    await vi.waitFor(() => expect(create).toHaveBeenCalled());
    expect(create.mock.calls[0][1].get("slug")).toBe("linzer-3");
  });

  it("refuses a taken one typed, with a free one to use", async () => {
    const { dialog } = await openDialog("Linzer");
    fireEvent.change(dialog.getByLabelText(address), {
      target: { value: "linzer" },
    });
    expect(dialog.getByRole("button", { name: "Create" })).toBeDisabled();
    fireEvent.click(dialog.getByRole("button", { name: "Use linzer-3" }));
    expect(dialog.getByLabelText(address)).toHaveValue("linzer-3");
    expect(dialog.getByRole("button", { name: "Create" })).toBeEnabled();
  });

  it("takes the editor's word on an address the page didn't know", async () => {
    const { dialog } = await openDialog("Pies", {
      message: '"pies" used to be the address of the plan now at "tarts"',
      slugConflict: "pies",
      formerSlugOf: "tarts",
      freeSlug: "pies-4",
    });
    fireEvent.click(dialog.getByRole("button", { name: "Create" }));
    expect(await dialog.findByLabelText(address)).toHaveValue("pies-4");
    expect(dialog.getByTestId(hint)).toHaveTextContent(
      "Old links to /group/pies open another plan of yours, so this one goes to /group/pies-4.",
    );
    expect(dialog.queryByRole("alert")).toBeNull();
  });
});

describe("Save it at a free address", () => {
  it("fills the form's address in and sends the form", () => {
    const sent = vi.fn();
    render(
      <form
        onSubmit={(event) => {
          event.preventDefault();
          sent(new FormData(event.currentTarget).get("slug"));
        }}
      >
        <input name="slug" defaultValue="" aria-label="Page address" />
        <FreeAddress slug="feast-2" />
      </form>,
    );
    fireEvent.click(
      screen.getByRole("button", { name: "Save it at /group/feast-2" }),
    );
    expect(sent).toHaveBeenCalledExactlyOnceWith("feast-2");
    expect(screen.getByLabelText("Page address")).toHaveValue("feast-2");
  });

  it("is not there without one", () => {
    const { container } = render(<FreeAddress />);
    expect(container).toBeEmptyDOMElement();
  });
});
