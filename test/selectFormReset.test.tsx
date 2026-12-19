// Deps wave 1: Radix Select 2.3+ follows its form's `reset` event and reports
// the value it mounted with through `onValueChange` (`undefined` with no
// default). React 19 resets a `<form action>` after every action, so the
// theme editor's preset select crashed on `undefined` after Save, and its
// controlled Neutral and Typeface selects went back to their mount-time
// values. The shared `Select` keeps 2.2's behaviour: a form reset never
// reaches `onValueChange`.

import { act, fireEvent, render } from "@testing-library/react";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@discontent/component-library/components/ui/select";

function Items() {
  return (
    <SelectContent>
      <SelectItem value="slate">Slate</SelectItem>
      <SelectItem value="stone">Stone</SelectItem>
    </SelectContent>
  );
}

/** Lets the reset's macrotask and any effect it scheduled run. */
async function settle() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 10));
  });
}

describe("Select inside a form that resets", () => {
  it("does not report a controlled select's mount-time value", async () => {
    const seen: string[] = [];
    function Controlled() {
      const [value, setValue] = useState("slate");
      return (
        <form data-testid="form">
          <Select
            value={value}
            onValueChange={(next) => {
              seen.push(next);
              setValue(next);
            }}
          >
            <SelectTrigger aria-label="Neutral">
              <SelectValue />
            </SelectTrigger>
            <Items />
          </Select>
          <button type="button" onClick={() => setValue("stone")}>
            Pick stone
          </button>
          <output>{value}</output>
        </form>
      );
    }
    const view = render(<Controlled />);
    act(() => view.getByRole("button", { name: "Pick stone" }).click());
    expect(view.container.querySelector("output")?.textContent).toBe("stone");

    act(() => (view.getByTestId("form") as HTMLFormElement).reset());
    await settle();

    expect(seen).toEqual([]);
    expect(view.container.querySelector("output")?.textContent).toBe("stone");

    /* A pick after the reset is the person's, and gets through. */
    fireEvent.change(view.container.querySelector("select")!, {
      target: { value: "slate" },
    });
    await settle();
    expect(seen).toEqual(["slate"]);
    expect(view.container.querySelector("output")?.textContent).toBe("slate");
  });

  it("does not hand an uncontrolled select's `undefined` to the handler", async () => {
    const onValueChange = vi.fn();
    const view = render(
      <form data-testid="form">
        <Select onValueChange={onValueChange}>
          <SelectTrigger aria-label="Preset">
            <SelectValue placeholder="Choose a preset…" />
          </SelectTrigger>
          <Items />
        </Select>
      </form>,
    );
    /* Pick one through the native select Radix renders inside a form. */
    const native = view.container.querySelector("select");
    expect(native).not.toBeNull();
    fireEvent.change(native!, { target: { value: "stone" } });
    await settle();
    expect(onValueChange.mock.calls).toEqual([["stone"]]);

    act(() => (view.getByTestId("form") as HTMLFormElement).reset());
    await settle();

    expect(onValueChange.mock.calls).toEqual([["stone"]]);

    /* A pick after the reset is the person's, and gets through. */
    fireEvent.change(native!, { target: { value: "slate" } });
    await settle();
    expect(onValueChange.mock.calls).toEqual([["stone"], ["slate"]]);
  });

  it("keeps a controlled select's value through a `<form action>`'s own reset", async () => {
    const seen: string[] = [];
    const action = vi.fn(async () => {});
    function Saved() {
      const [value, setValue] = useState("slate");
      return (
        <form action={action}>
          <input name="note" defaultValue="first" aria-label="Note" />
          <Select
            value={value}
            onValueChange={(next) => {
              seen.push(next);
              setValue(next);
            }}
          >
            <SelectTrigger aria-label="Neutral">
              <SelectValue />
            </SelectTrigger>
            <Items />
          </Select>
          <button type="button" onClick={() => setValue("stone")}>
            Pick stone
          </button>
          <button type="submit">Save</button>
          <output>{value}</output>
        </form>
      );
    }
    const view = render(<Saved />);
    act(() => view.getByRole("button", { name: "Pick stone" }).click());
    const note = view.getByRole("textbox", {
      name: "Note",
    }) as HTMLInputElement;
    fireEvent.change(note, { target: { value: "edited" } });

    await act(async () => view.getByRole("button", { name: "Save" }).click());
    await settle();

    expect(action).toHaveBeenCalledTimes(1);
    /* React 19 reset the form after the action: the plain input is back. */
    expect(note.value).toBe("first");
    expect(seen).toEqual([]);
    expect(view.container.querySelector("output")?.textContent).toBe("stone");
  });
});
