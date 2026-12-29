// The edit pages of a page, a term and a feature after a refused save: what
// changed since the form was opened, a choice for what both changed, and the
// form filled again over the newer version. The real forms, with the save
// itself answered by the test.

import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

import { BASE_VERSION_FIELD } from "@discontent/cms/forms/formState";
import {
  FEATURE_FORM,
  featureOf,
} from "recipe-website-common/components/Form/FeaturedRecipe/featureMerge";
import { planMerge } from "recipe-website-common/util/threeWayMerge";

import EditPageForm from "../websites/recipe-website/editor/src/app/(editor)/(pages)/pages/edit/[...slug]/form";
import EditFeaturedRecipeForm from "../websites/recipe-website/editor/src/app/(recipes)/featured-recipe/[slug]/edit/form";
import EditTermForm from "../websites/recipe-website/editor/src/app/(recipes)/tags/[tag]/edit/form";

const actions = vi.hoisted(() => ({
  page: vi.fn(),
  term: vi.fn(),
  feature: vi.fn(),
}));
vi.mock("../websites/recipe-website/editor/controller/actions/pages", () => ({
  updatePage: actions.page,
}));
vi.mock(
  "../websites/recipe-website/editor/controller/actions/tagTerms",
  () => ({ saveTermFromForm: actions.term }),
);
vi.mock(
  "../websites/recipe-website/editor/controller/actions/featuredRecipes",
  () => ({ updateFeaturedRecipe: actions.feature }),
);
vi.mock("next/link", () => ({
  default: ({ href, children }: { href: string; children: unknown }) => (
    <a href={href}>{children as never}</a>
  ),
}));

beforeAll(() => {
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
});
afterAll(() => {
  vi.unstubAllGlobals();
});
beforeEach(() => {
  for (const action of Object.values(actions)) action.mockReset();
});

const settle = () =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 50));
  });
const field = (name: string) =>
  document.querySelector<HTMLInputElement>(`[name="${name}"]`)!;
const type = (name: string, value: string) =>
  fireEvent.change(field(name), { target: { value } });
const submit = () =>
  fireEvent.click(screen.getByRole("button", { name: "Submit" }));
/** What the action was sent, and what it was bound to, call by call. */
const sent = (mock: typeof actions.page, call: number) =>
  mock.mock.calls[call]!.at(-1) as FormData;
const bound = (mock: typeof actions.page, call: number) =>
  mock.mock.calls[call]!.slice(0, -2);
/** A save refused once, over `record`; the next one is taken. */
const refuseOnce = (
  mock: typeof actions.page,
  noun: string,
  slug: string,
  record: object,
) =>
  mock
    .mockResolvedValueOnce({
      message: `This ${noun} changed since you opened it, so nothing was saved yet.`,
      changed: { slug, version: "v2", record },
    })
    .mockResolvedValue({ message: "", errors: {} });
const panel = () => screen.findByTestId("changed-since-opened");
const press = async (name: string) => {
  fireEvent.click(within(await panel()).getByRole("button", { name }));
  await settle();
};

const ABOUT = { name: "About", content: "One.\nTwo.", date: 1000 };

describe("a page's edit form after a refused save", () => {
  const open = async () => {
    render(<EditPageForm page={ABOUT} slug="about" version="v1" />);
    await settle();
  };

  it("joins both changes and saves over the newer version", async () => {
    refuseOnce(actions.page, "page", "about", {
      ...ABOUT,
      content: "One.\nThree.",
      date: 2000,
    });
    await open();
    type("name", "About us");
    submit();

    expect(await panel()).toHaveTextContent(
      "This page changed since you opened it",
    );
    expect(sent(actions.page, 0).get(BASE_VERSION_FIELD)).toBe("v1");
    expect(bound(actions.page, 0)).toEqual([1000, "about"]);
    expect(screen.getByTestId("merge-content")).toHaveTextContent("Three.");
    expect(screen.getByTestId("merge-mine-only")).toHaveTextContent("name");
    expect(field("name")).toHaveValue("About us");

    await press("Keep both changes");
    expect(screen.queryByTestId("changed-since-opened")).toBeNull();
    expect(screen.getByTestId("form-merged")).toHaveTextContent(
      "Both changes are in the form.",
    );
    expect(actions.page).toHaveBeenCalledTimes(1);

    submit();
    await waitFor(() => expect(actions.page).toHaveBeenCalledTimes(2));
    const second = sent(actions.page, 1);
    expect(second.get(BASE_VERSION_FIELD)).toBe("v2");
    expect(second.get("name")).toBe("About us");
    expect(second.get("content")).toBe("One.\nThree.");
    /* The stored date is half of its place in the index. */
    expect(bound(actions.page, 1)).toEqual([2000, "about"]);
  });

  it("asks which to keep for what both changed, and can keep only one side", async () => {
    refuseOnce(actions.page, "page", "about", { ...ABOUT, name: "Us" });
    await open();
    type("name", "Me");
    submit();
    expect(
      within(await panel()).getByRole("button", { name: "Keep both changes" }),
    ).toBeDisabled();
    await press("Keep only the newer version");
    expect(field("name")).toHaveValue("Us");
    expect(field(BASE_VERSION_FIELD)).toHaveValue("v2");
  });

  it("reads a cleared address as the one it has, not as a change", async () => {
    refuseOnce(actions.page, "page", "about", { ...ABOUT, content: "Three." });
    await open();
    type("slug", "");
    submit();
    await panel();
    expect(screen.queryByTestId("merge-slug")).toBeNull();
    expect(screen.queryByTestId("merge-mine-only")).toBeNull();
  });

  it("keeps what was typed when another field is refused, with nothing to join", async () => {
    actions.page.mockResolvedValue({
      message: "Failed to save page.",
      errors: { name: ["Too short"] },
    });
    await open();
    type("name", "A");
    submit();
    expect(await screen.findByText("Too short")).toBeTruthy();
    expect(field("name")).toHaveValue("A");
    expect(screen.queryByTestId("changed-since-opened")).toBeNull();
    expect(field(BASE_VERSION_FIELD)).toHaveValue("v1");
  });
});

describe("a term's edit form after a refused save", () => {
  it("joins aliases from both, and keeps a picture's address", async () => {
    const soups = { label: "Soups", aliases: ["broths"], pinned: ["stew"] };
    refuseOnce(actions.term, "term", "soups", {
      ...soups,
      aliases: ["broths", "chowders"],
      image: "new.jpg",
      auto: true,
    });
    render(
      <EditTermForm
        slug="soups"
        hasRecord
        initial={soups}
        version="v1"
        parentOptions={[]}
        pinnedSuggestions={[]}
      />,
    );
    await settle();
    type("label", "Hot soups");
    type("imageUrlInput", "https://example.com/pot.jpg");
    submit();

    expect(await panel()).toHaveTextContent("Its picture changed too.");
    expect(screen.getByTestId("merge-aliases")).toHaveTextContent("chowders");
    await press("Keep both changes");
    submit();
    await waitFor(() => expect(actions.term).toHaveBeenCalledTimes(2));
    const second = sent(actions.term, 1);
    expect(second.get("label")).toBe("Hot soups");
    expect(second.get("aliases[1]")).toBe("chowders");
    expect(second.get("pinned[0]")).toBe("stew");
    expect(second.get("imageImportUrl")).toBe("https://example.com/pot.jpg");
    expect(second.get(BASE_VERSION_FIELD)).toBe("v2");
  });
});

describe("a feature's edit form", () => {
  it("sends the version it was opened on and joins a note", async () => {
    refuseOnce(actions.feature, "feature", "front", {
      term: "soups",
      date: 1000,
      note: "Theirs.",
    });
    render(
      <EditFeaturedRecipeForm
        featuredRecipe={{ term: "soups", date: 1000 }}
        slug="front"
        version="v1"
      />,
    );
    await settle();
    type("term", "stews");
    submit();
    await panel();
    expect(sent(actions.feature, 0).get(BASE_VERSION_FIELD)).toBe("v1");
    expect(screen.getByTestId("merge-note")).toHaveTextContent("Theirs.");
    await press("Keep both changes");
    expect(field("term")).toHaveValue("stews");
    expect(field("note")).toHaveValue("Theirs.");
  });

  it("asks about a recipe on one side and a group on the other as one thing", () => {
    const { valuesOf, mergeFields } = FEATURE_FORM;
    const { rows } = planMerge(
      mergeFields,
      valuesOf({ recipe: "stew", date: 1 }, "front"),
      valuesOf({ group: "week", date: 1 }, "front"),
      valuesOf({ recipe: "pie", date: 1 }, "front"),
    );
    expect(rows).toMatchObject([
      { kind: "clash", field: { key: "target" }, base: { slug: "stew" } },
    ]);
    expect(featureOf(valuesOf({ group: "week", date: 1 }, "x"))).toEqual({
      group: "week",
      note: "",
      date: 1,
    });
  });
});
