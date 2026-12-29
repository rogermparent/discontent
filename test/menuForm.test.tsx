// The menu form: every level of a menu is on it and in what it posts, a page
// can be picked, and a link that goes nowhere is said to.

import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { mkdtemp, outputJson, readJson, rm } from "fs-extra";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import MenuForm from "../packages/menus-collection/components/Form";
import updateMenu from "../packages/menus-collection/controller/actions/update";
import {
  countDeadLinks,
  deadLinkReason,
  type MenuDestination,
} from "../packages/menus-collection/controller/destinations";
import type { MenuItem } from "../packages/menus-collection/controller/types";

const PAGES: MenuDestination[] = [
  { href: "/", name: "Home page" },
  { href: "/about", name: "About" },
  { href: "/project/notes", name: "Notes", kind: "Project" },
];

const NESTED: MenuItem[] = [
  {
    name: "Work",
    href: "/",
    children: [
      { name: "Talks", href: "/talks" },
      {
        name: "Projects",
        href: "",
        children: [{ name: "Notes", href: "/project/notes" }],
      },
    ],
  },
  { name: "Elsewhere", href: "https://example.com" },
];

let contentDirectory: string;

beforeEach(async () => {
  /* Radix's Select asks the pointer and scrolls, which jsdom can't. */
  Element.prototype.hasPointerCapture = () => false;
  Element.prototype.scrollIntoView = () => {};
  contentDirectory = await mkdtemp(join(tmpdir(), "menu-form-"));
  vi.stubEnv("CONTENT_DIRECTORY", contentDirectory);
});

afterEach(async () => {
  vi.unstubAllEnvs();
  await rm(contentDirectory, { recursive: true, force: true });
});

function renderForm(items: MenuItem[] | undefined, destinations = PAGES) {
  const { container } = render(
    <form>
      <MenuForm
        menu={items && { items }}
        state={{ message: "" }}
        destinations={destinations}
      />
    </form>,
  );
  return container.querySelector("form")!;
}

const field = (form: HTMLElement, name: string) =>
  form.querySelector<HTMLInputElement>(`[name="${name}"]`)!;

async function save(form: HTMLFormElement): Promise<MenuItem[]> {
  await updateMenu(
    async () => "owner@example.com",
    "header",
    { message: "" },
    new FormData(form),
  );
  return (await readJson(join(contentDirectory, "menus/header/menu.json")))
    .items;
}

describe("the menu form", () => {
  it("saves a nested menu as it was", async () => {
    await outputJson(join(contentDirectory, "menus/header/menu.json"), {
      items: NESTED,
    });
    expect(await save(renderForm(NESTED))).toEqual(NESTED);
  });

  it("saves an item added under another, and leaves empty rows out", async () => {
    const form = renderForm([{ name: "Work", href: "/" }]);
    fireEvent.click(screen.getByRole("button", { name: "Append child" }));
    fireEvent.click(screen.getByRole("button", { name: "Append child" }));
    fireEvent.click(screen.getByRole("button", { name: "Append" }));
    fireEvent.change(field(form, "items[0].children[0].name"), {
      target: { value: "Talks" },
    });
    expect(await save(form)).toEqual([
      { name: "Work", href: "/", children: [{ name: "Talks", href: "" }] },
    ]);
  });

  it("fills in the page that is picked", async () => {
    const form = renderForm(undefined);
    fireEvent.click(screen.getByRole("button", { name: "Append" }));
    const picker = screen.getByRole("combobox", { name: "Page" });
    expect(picker).toHaveTextContent("Pick a page");
    fireEvent.keyDown(picker, { key: "Enter" });
    fireEvent.keyDown(
      within(screen.getByRole("listbox")).getByRole("option", {
        name: "Project: Notes",
      }),
      { key: "Enter" },
    );
    expect(await save(form)).toEqual([
      { name: "Notes", href: "/project/notes" },
    ]);
  });

  it("shows which page an address is", () => {
    renderForm([{ name: "Me", href: "/about/" }]);
    expect(screen.getByRole("combobox", { name: "Page" })).toHaveTextContent(
      "About",
    );
  });

  it("warns about a dead link once typing pauses, not as the box is left", async () => {
    const form = renderForm(undefined);
    fireEvent.click(screen.getByRole("button", { name: "Append" }));
    const warning = screen.getByRole("status");
    expect(warning).toBeEmptyDOMElement();
    const href = field(form, "items[0].href");
    fireEvent.change(href, { target: { value: "/gone" } });
    /* A warning here would move Submit from under the click that left it. */
    fireEvent.blur(href);
    expect(warning).toBeEmptyDOMElement();
    await waitFor(() =>
      expect(warning).toHaveTextContent("This site has no page at “/gone”."),
    );
    expect(href).toHaveAccessibleDescription(/no page at/);
    fireEvent.change(href, { target: { value: "/about" } });
    expect(warning).toBeEmptyDOMElement();
  });

  it("has no picker and no warnings for a site that lists no pages", () => {
    render(
      <MenuForm
        menu={{ items: [{ name: "Gone", href: "/gone" }] }}
        state={{ message: "" }}
      />,
    );
    expect(screen.queryByRole("combobox")).toBeNull();
    expect(screen.getByRole("status")).toBeEmptyDOMElement();
  });
});

describe("deadLinkReason", () => {
  it.each([
    "/",
    "/about",
    "/about/?from=menu#top",
    "https://example.com",
    "//example.com",
    "mailto:jane@example.com",
    "#contact",
    "/uploads/resume.pdf",
  ])("lets %j be", (href) => {
    expect(deadLinkReason(href, PAGES)).toBeUndefined();
  });

  it.each([
    ["", "no address"],
    ["/gone", "no page at “/gone”"],
    ["/project/gone", "no page at"],
    ["about", "needs a / in front"],
    ["example.com/work", "needs https:// in front"],
  ])("explains %j", (href, reason) => {
    expect(deadLinkReason(href, PAGES)).toContain(reason);
  });

  it("counts nested ones, and lets a heading have no address", () => {
    expect(countDeadLinks(NESTED, PAGES)).toBe(1);
    expect(countDeadLinks([{ name: "Empty", href: "" }], PAGES)).toBe(1);
    expect(countDeadLinks(undefined, PAGES)).toBe(0);
  });
});
