import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import {
  watchWork,
  type Work,
} from "../websites/recipe-website/editor/src/pwa/shell/work";

/*
 * 70e: when the installed app asks before a tab switch
 * (`editor/src/pwa/shell/work.ts`): the page holds typing nothing keeps.
 */

let work: Work;
const watch = (onForm: boolean) => {
  work = watchWork(window, () => onForm);
};
afterEach(() => {
  work.stop();
  cleanup();
});

const type = (field: HTMLElement, value: string) =>
  fireEvent.input(field, { target: { value } });

describe("watchWork", () => {
  it("on a form, any typing or press in it counts, until the page goes", () => {
    watch(true);
    render(
      <form>
        <input aria-label="Name" />
        <button type="button">Add a row</button>
        <button type="submit">Save</button>
        <a href="#steps">Steps</a>
      </form>,
    );
    expect(work.held()).toBe(false);
    fireEvent.click(screen.getByText("Steps"));
    fireEvent.submit(screen.getByText("Save"));
    expect(work.held()).toBe(false);
    fireEvent.click(screen.getByText("Add a row"));
    expect(work.held()).toBe(true);
    work.clear();
    type(screen.getByLabelText("Name"), "Dal");
    expect(work.held()).toBe(true);
    work.clear();
    expect(work.held()).toBe(false);
  });

  it("elsewhere, a text field that says something else, while it is there", () => {
    watch(false);
    const page = render(
      <>
        <input aria-label="Add" defaultValue="" />
        <input aria-label="Done" type="checkbox" />
        <button type="button">Bookmark</button>
      </>,
    );
    fireEvent.click(screen.getByText("Bookmark"));
    fireEvent.click(screen.getByLabelText("Done"));
    expect(work.held()).toBe(false);
    type(screen.getByLabelText("Add"), "2 eggs");
    expect(work.held()).toBe(true);
    /* Added, and the field is empty again. */
    type(screen.getByLabelText("Add"), "");
    expect(work.held()).toBe(false);
    type(screen.getByLabelText("Add"), "milk");
    page.unmount();
    expect(work.held()).toBe(false);
  });

  it("not a search, nor what the page keeps; and a page can say it holds some", () => {
    watch(true);
    const { rerender } = render(
      <>
        <input aria-label="Search" type="search" />
        <div data-shell-kept>
          <textarea aria-label="Ask" />
        </div>
      </>,
    );
    type(screen.getByLabelText("Search"), "dal");
    type(screen.getByLabelText("Ask"), "a plan for 8");
    expect(work.held()).toBe(false);
    rerender(<div data-holds-work />);
    expect(work.held()).toBe(true);
  });
});
