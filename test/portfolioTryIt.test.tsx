import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { ProjectIndexEntry } from "@discontent/projects-collection/controller/data/readIndex";
import { TryIt } from "../websites/portfolio/common/components/TryIt";
import {
  canPutBack,
  diffLines,
  edit,
  fileLines,
  initialState,
  isDirty,
  lastOf,
  parseState,
  putBack,
  save,
  touchedBy,
  type TryState,
} from "../websites/portfolio/common/components/TryIt/model";
import type { Kind } from "../websites/portfolio/common/components/TryIt/kinds";
import { samplesFor } from "../websites/portfolio/common/components/TryIt/samples";
import { scaleIngredient } from "../websites/portfolio/common/components/TryIt/scale";

/*
 * The portfolio's Try it posture: a small working editor on the home page. Its
 * claims are about the engine (a rename keeps the address, a move leaves the old
 * one behind, history only grows), so they are checked here as claims.
 */

const PROJECTS = [
  {
    slug: "a-side-thing",
    name: "A side thing",
    date: Date.UTC(2026, 1, 1),
    summary: "Newest, and not the lead.",
  },
  {
    slug: "the-lead",
    name: "The lead",
    date: Date.UTC(2025, 1, 1),
    summary: "What it is.",
    role: "Design & build",
    tags: ["next.js", "cms"],
    featured: true,
  },
] as ProjectIndexEntry[];

const samples = samplesFor(PROJECTS);
const start = initialState(samples);

/** The last two saves, as "What your last save touched" reads them. */
function touchedNames(state: TryState, kind: Kind): string[] {
  const saves = state.saves[kind];
  return touchedBy(kind, saves[saves.length - 2], lastOf(saves)).map(
    ({ what }) => what,
  );
}

const saved = (state: TryState, kind: Kind, changes: Record<string, string>) =>
  save(
    Object.entries(changes).reduce(
      (current, [field, value]) => edit(current, kind, field, value),
      state,
    ),
    kind,
  );

describe("scaling an ingredient", () => {
  const scaled = (line: string, factor: readonly [number, number]) => {
    const { amount, rest } = scaleIngredient(line, factor);
    return amount ? `${amount} ${rest}` : rest;
  };

  it.each([
    ["2 cups flour", [1, 2], "1 cup flour"],
    ["1 1/4 cups sugar", [1, 2], "5/8 cup sugar"],
    ["1/2 cup jam", [2, 1], "1 cup jam"],
    ["3/4 cup milk", [2, 1], "1 1/2 cups milk"],
    ["2 14 oz cans beans", [2, 1], "4 14 oz cans beans"],
    ["1 egg, beaten", [2, 1], "2 eggs, beaten"],
    ["1 cupcake", [2, 1], "2 cupcake"],
    ["Salt, to taste", [2, 1], "Salt, to taste"],
    ["1/0 cup nothing", [2, 1], "1/0 cup nothing"],
  ] as const)("%s by %j", (line, factor, expected) => {
    expect(scaled(line, factor)).toBe(expected);
  });
});

describe("a save", () => {
  it("has nothing to do until something changes", () => {
    expect(isDirty(start, "recipe")).toBe(false);
    expect(save(start, "recipe")).toBe(start);
    // Spaces the file would not hold are not a change either.
    expect(
      isDirty(edit(start, "recipe", "name", "Linzer cookies "), "recipe"),
    ).toBe(false);
  });

  it("keeps the address when the name changes", () => {
    const next = saved(start, "recipe", { name: "Raspberry linzers" });
    expect(lastOf(next.saves.recipe)).toMatchObject({
      message: "Update recipe: linzer-cookies",
      slug: "linzer-cookies",
      values: { name: "Raspberry linzers" },
    });
    expect(lastOf(next.saves.recipe).formerSlugs).toBeUndefined();
    expect(touchedNames(next, "recipe")).toEqual([
      "Its own page",
      "The Christmas cookie plan",
      "Its other tag pages",
      "The recipe list",
      "Search",
    ]);
  });

  it("leaves the old address behind when the item moves", () => {
    const next = saved(start, "recipe", { slug: "Raspberry Linzers" });
    expect(lastOf(next.saves.recipe)).toMatchObject({
      slug: "raspberry-linzers",
      formerSlugs: ["linzer-cookies"],
    });
    expect(touchedNames(next, "recipe")).toContain("Its old address");
    // Moving back drops the address it lives at from the ones it left.
    const back = saved(next, "recipe", { slug: "linzer-cookies" });
    expect(lastOf(back.saves.recipe).formerSlugs).toEqual([
      "raspberry-linzers",
    ]);
  });

  it("promises an old address only where the site keeps one", () => {
    const next = saved(start, "project", { slug: "elsewhere" });
    expect(lastOf(next.saves.project).slug).toBe("elsewhere");
    expect(lastOf(next.saves.project).formerSlugs).toBeUndefined();
    expect(touchedNames(next, "project")).not.toContain("Its old address");
  });

  it("keeps the name and the address when either is cleared", () => {
    const next = saved(start, "recipe", {
      name: " ",
      slug: "",
      makes: "12 cookies",
    });
    expect(lastOf(next.saves.recipe)).toMatchObject({
      slug: "linzer-cookies",
      values: { name: "Linzer cookies", makes: "12 cookies" },
    });
    expect(next.drafts.recipe.name).toBe("Linzer cookies");
  });

  it("touches only the recipe's page for a changed yield", () => {
    const next = saved(start, "recipe", { makes: "30 cookies" });
    expect(touchedNames(next, "recipe")).toEqual(["Its own page"]);
  });

  it("names the tags that came and went", () => {
    const next = saved(start, "recipe", { tags: "Cookies, gifts" });
    expect(touchedNames(next, "recipe")).toEqual([
      "Its own page",
      "The “gifts” tag",
      "The “christmas” tag",
      "Search",
    ]);
  });
});

describe("putting an earlier save back", () => {
  it("adds a save, and leaves the address where it is", () => {
    const moved = saved(start, "recipe", {
      name: "Jam sandwiches",
      slug: "jam-sandwiches",
    });
    const next = putBack(moved, "recipe", 1);
    expect(next.saves.recipe).toHaveLength(4);
    expect(lastOf(next.saves.recipe)).toMatchObject({
      message: "Restore recipe: jam-sandwiches",
      slug: "jam-sandwiches",
      formerSlugs: ["linzer-cookies"],
      values: { name: "Linzer cookies" },
    });
    expect(isDirty(next, "recipe")).toBe(false);
  });

  it("offers nothing for the save that is there now", () => {
    expect(canPutBack(start, "recipe", 0)).toBe(true);
    expect(canPutBack(start, "recipe", 1)).toBe(false);
    expect(putBack(start, "recipe", 1)).toBe(start);
  });
});

describe("the file", () => {
  it("shows an ingredient on one line and a change as two", () => {
    const lines = fileLines({
      name: "A",
      ingredients: [{ ingredient: "2 cups flour" }, { ingredient: "1 egg" }],
    });
    expect(lines).toContain('    { "ingredient": "2 cups flour" },');
    expect(diffLines(["a", "b", "c"], ["a", "x", "c"])).toEqual([
      { type: "same", text: "a" },
      { type: "removed", text: "b" },
      { type: "added", text: "x" },
      { type: "same", text: "c" },
    ]);
  });
});

describe("the samples", () => {
  it("takes the portfolio's from its first featured work", () => {
    expect(samples.project[1]).toEqual({
      slug: "the-lead",
      values: {
        name: "The lead",
        summary: "What it is.",
        role: "Design & build",
        tags: "next.js, cms",
      },
    });
  });

  it("falls back to the newest, then to a made-up one", () => {
    expect(samplesFor([PROJECTS[0]]).project[1].slug).toBe("a-side-thing");
    expect(samplesFor([]).project[1].slug).toBe("a-first-project");
  });
});

describe("what the tab remembers", () => {
  it("reads back its own state", () => {
    const next = saved(start, "recipe", { name: "Raspberry linzers" });
    expect(parseState(JSON.stringify(next), start)).toEqual(next);
  });

  it.each([
    ["nothing", ""],
    ["not JSON", "{"],
    ["null", "null"],
    ["another shape", '{"kind":"recipe"}'],
    ["another kind", JSON.stringify({ ...start, kind: "novel" })],
    [
      "another build's samples",
      JSON.stringify(initialState(samplesFor([PROJECTS[0]]))),
    ],
    [
      "a field that is not text",
      JSON.stringify(edit(start, "recipe", "name", "x")).replace(
        '"name":"x"',
        '"name":7',
      ),
    ],
  ])("ignores %s", (_, raw) => {
    expect(parseState(raw, start)).toBeNull();
  });
});

describe("the page", () => {
  beforeEach(() => {
    sessionStorage.clear();
    Element.prototype.scrollIntoView = () => {};
  });
  afterEach(cleanup);

  const pane = (id: string) => within(screen.getByTestId(id));

  it("follows an edit, a save and a put back", () => {
    render(<TryIt statement="Go on, change something." samples={samples} />);
    expect(
      screen.getByRole("heading", {
        level: 1,
        name: "Go on, change something.",
      }),
    ).toBeTruthy();
    expect(screen.getByRole("status").textContent).toContain("Saved.");

    fireEvent.change(screen.getByLabelText("Name"), {
      target: { value: "Raspberry linzers" },
    });
    expect(screen.getByRole("status").textContent).toBe("Not saved yet.");
    expect(pane("try-page").getByText("Raspberry linzers")).toBeTruthy();
    expect(screen.getByTestId("try-file").textContent).toContain(
      'Added: +   "name": "Raspberry linzers"',
    );
    expect(screen.getByTestId("try-touched").textContent).not.toContain(
      "The recipe list",
    );

    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(pane("try-history").getAllByRole("listitem")).toHaveLength(3);
    expect(screen.getByTestId("try-touched").textContent).toContain(
      "The recipe list",
    );
    expect(screen.getByTestId("try-file").textContent).not.toContain("Added:");

    fireEvent.click(screen.getByRole("button", { name: /^Put back save 2:/ }));
    expect((screen.getByLabelText("Name") as HTMLInputElement).value).toBe(
      "Linzer cookies",
    );

    fireEvent.click(screen.getByRole("button", { name: "Start over" }));
    expect(pane("try-history").getAllByRole("listitem")).toHaveLength(2);
    expect(screen.queryByRole("button", { name: "Start over" })).toBeNull();
  });

  it("scales the recipe on its page and nowhere else", () => {
    render(<TryIt samples={samples} />);
    fireEvent.click(screen.getByRole("button", { name: "½× half" }));
    expect(screen.getByTestId("try-ingredients").textContent).toContain(
      "1/4 cup raspberry jam",
    );
    expect(screen.getByRole("status").textContent).toContain("Saved.");
  });

  it("swaps the recipe for the site's own work and back", () => {
    render(<TryIt samples={samples} />);
    fireEvent.click(
      screen.getByRole("button", { name: "Edit: This portfolio" }),
    );
    expect((screen.getByLabelText("Name") as HTMLInputElement).value).toBe(
      "The lead",
    );
    expect(screen.getByTestId("try-file").textContent).toContain(
      "projects/data/the-lead/project.json",
    );
    fireEvent.click(screen.getByRole("button", { name: "Edit: A recipe" }));
    expect((screen.getByLabelText("Name") as HTMLInputElement).value).toBe(
      "Linzer cookies",
    );
  });
});
