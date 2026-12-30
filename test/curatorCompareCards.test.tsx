import { afterEach, describe, expect, it, vi } from "vitest";
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

/*
 * A comparison on `/curator`: the set to check (ticks, why each is there, any
 * other recipe added), and the recipes compared (what they share, the odd one
 * out, each difference marked and linked to its line, the amounts at a size
 * the reader picks). `fetch` is stubbed: no editor, no model.
 */

vi.mock("next/link", () => ({
  default: ({
    href,
    children,
    prefetch: _,
    onNavigate: __,
    ...rest
  }: {
    href: string;
    children: unknown;
    prefetch?: unknown;
    onNavigate?: unknown;
  }) => (
    <a href={href} {...rest}>
      {children as never}
    </a>
  ),
}));
const pushed = vi.hoisted(() => [] as string[]);
const address = vi.hoisted(() => ({ query: "" }));
vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(address.query),
  useRouter: () => ({
    push: (href: string) => pushed.push(href),
    replace() {},
    refresh() {},
  }),
}));

const { CompareResults } =
  await import("../websites/recipe-website/editor/src/curator/CompareCards");
const { CuratorApp } =
  await import("../websites/recipe-website/editor/src/curator/CuratorApp");
type CompareOutcome =
  import("../websites/recipe-website/editor/controller/agent/intents/compare").CompareOutcome;
const { compareSetSide } =
  await import("../websites/recipe-website/common/util/compareSetSide");
const { compareTables } =
  await import("../websites/recipe-website/common/util/compareSide");
const { readGramsBankEntries } =
  await import("../websites/recipe-website/common/controller/data/readGramsBank");
const { readNutritionBankData } =
  await import("../websites/recipe-website/common/controller/data/readNutritionBank");
const { SHORTBREADS } = await import("./support/shortbreads");

afterEach(() => {
  vi.unstubAllGlobals();
  pushed.length = 0;
  address.query = "";
});

const tables = compareTables(
  await readGramsBankEntries("/no/content/here"),
  await readNutritionBankData("/no/content/here"),
);
const sides = Object.entries(SHORTBREADS).map(([slug, recipe]) =>
  compareSetSide(slug, recipe, tables),
);
const names = Object.fromEntries(sides.map(({ slug, name }) => [slug, name]));

const RECIPES = [
  ...sides.map(({ slug, name }) => ({ slug, name, date: 1, ingredients: [] })),
  { slug: "tray-bake", name: "Granny's Tray Bake", date: 1, ingredients: [] },
];

function stubEditor() {
  const posts: Record<string, unknown>[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string | URL, init?: RequestInit) => {
      if (init?.method === "POST") {
        posts.push(JSON.parse(String(init.body)));
        return Response.json({ job: "01RUN", status: "running" });
      }
      return String(input).includes("/search/version")
        ? Response.json({ version: "1" })
        : Response.json(RECIPES);
    }),
  );
  return posts;
}

const show = (node: React.ReactNode) =>
  render(
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { queries: { retry: false } } })
      }
    >
      {node}
    </QueryClientProvider>,
  );

describe("the set to check", () => {
  const outcome: CompareOutcome = {
    kind: "compare",
    subject: "millionaire shortbread",
    otherNames: ["caramel slice"],
    found: [
      {
        slug: "millionaires-shortbread",
        name: "Millionaire's Shortbread",
        why: "Its name says “millionaire shortbread”.",
        ticked: true,
      },
      {
        slug: "caramel-slice",
        name: "Caramel Slice",
        why: "“Caramel slice” is another name for it.",
        ticked: true,
      },
      {
        slug: "lemon-shortbread",
        name: "Lemon Shortbread",
        why: "Its name says “shortbread”.",
        ticked: false,
      },
    ],
  };

  it("shows why each is there, and compares only what is ticked", async () => {
    stubEditor();
    const start = vi.fn();
    show(
      <CompareResults outcome={outcome} compare={{ start, starting: false }} />,
    );
    expect(screen.getByTestId("compare-found")).toHaveTextContent(
      "I found 2, and 1 that might be.",
    );
    const lemon = screen.getByRole("checkbox", { name: "Lemon Shortbread" });
    expect(lemon).not.toBeChecked();
    expect(lemon).toHaveAccessibleDescription("Its name says “shortbread”.");
    fireEvent.click(lemon);
    fireEvent.click(screen.getByRole("checkbox", { name: "Caramel Slice" }));
    fireEvent.click(screen.getByRole("button", { name: "Compare these 2" }));
    expect(start).toHaveBeenCalledWith("millionaire shortbread", [
      "millionaires-shortbread",
      "lemon-shortbread",
    ]);
  });

  it("waits for two, and takes any other recipe by name", async () => {
    stubEditor();
    const start = vi.fn();
    show(
      <CompareResults outcome={outcome} compare={{ start, starting: false }} />,
    );
    fireEvent.click(screen.getByRole("checkbox", { name: "Caramel Slice" }));
    expect(
      screen.getByRole("button", { name: "Compare these" }),
    ).toBeDisabled();
    expect(screen.getByText("Pick two or more.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Add another recipe" }));
    fireEvent.change(screen.getByLabelText("Add another"), {
      target: { value: "granny" },
    });
    fireEvent.click(
      await screen.findByRole("button", { name: "Add Granny's Tray Bake" }),
    );
    expect(
      screen.getByRole("checkbox", { name: "Granny's Tray Bake" }),
    ).toBeChecked();
    fireEvent.click(screen.getByRole("button", { name: "Compare these 2" }));
    expect(start).toHaveBeenCalledWith("millionaire shortbread", [
      "millionaires-shortbread",
      "tray-bake",
    ]);
  });
});

const COMPARED: CompareOutcome = {
  kind: "compare",
  subject: "millionaire shortbread",
  result: {
    sides,
    apart: {
      "salted-caramel-millionaire-bars": [
        {
          text: "Its caramel is sugar boiled with cream.",
          lines: [{ slug: "salted-caramel-millionaire-bars", line: "s4" }],
        },
      ],
    },
    shared: [
      {
        text: "A baked base with caramel and chocolate.",
        lines: [{ slug: "millionaires-shortbread", line: "i2" }],
      },
    ],
    ways: [],
  },
};

describe("the recipes compared", () => {
  it("sets the odd one out apart, its differences marked and linked", () => {
    show(<CompareResults outcome={COMPARED} />);
    const odd = screen.getByTestId("compare-odd");
    expect(odd).toHaveAttribute("data-slug", "salted-caramel-millionaire-bars");
    const marks = within(odd)
      .getAllByTestId("compare-difference")
      .map((each) => each.textContent);
    expect(marks.slice(0, 2)).toEqual([
      "no sweetened condensed milk",
      "3.7× the sugar",
    ]);
    const cream = within(odd).getByRole("link", {
      name: "the only one with heavy cream",
    });
    expect(cream).toHaveAttribute(
      "href",
      expect.stringMatching(
        /^\/recipe\/salted-caramel-millionaire-bars#ingredient-\d+$/,
      ),
    );
    expect(cream.querySelector("mark")).not.toBeNull();
    /* What the model says, with the words it goes by and the way to them. */
    const claim = within(odd).getByTestId("compare-claim");
    expect(claim).toHaveTextContent("Its caramel is sugar boiled with cream.");
    expect(within(claim).getByRole("link")).toHaveAttribute(
      "href",
      "/recipe/salted-caramel-millionaire-bars#step-4",
    );
    expect(claim.querySelector("q")).toHaveTextContent(/cream/);
    /* The others under it, each once, the furthest first. */
    const others = screen
      .getAllByTestId("compare-recipe")
      .map((each) => each.getAttribute("data-slug"));
    expect(others).toHaveLength(5);
    expect(others[0]).toBe("caramel-slice");
    expect(others.at(-1)).toBe("millionaires-shortbread");
  });

  it("says who differs, by amount, and everyone when asked", () => {
    show(<CompareResults outcome={COMPARED} />);
    const butter = screen
      .getAllByTestId("compare-field")
      .find((each) => each.getAttribute("data-field") === "butter")!;
    expect(butter).toHaveTextContent("Usually about 310 g");
    expect(within(butter).getAllByRole("listitem")).toHaveLength(3);
    expect(butter).toHaveTextContent("The other 3 are close.");
    fireEvent.click(within(butter).getByRole("button", { name: /Show all 6/ }));
    expect(within(butter).getAllByRole("listitem")).toHaveLength(6);
    const salt = screen
      .getAllByTestId("compare-field")
      .find((each) => each.getAttribute("data-field") === "salt")!;
    expect(salt).toHaveTextContent("no amount given");
    /* What one alone has, or does, is said in a line. */
    const field = (key: string) =>
      screen
        .getAllByTestId("compare-field")
        .find((each) => each.getAttribute("data-field") === key)!;
    expect(field("rice flour")).toHaveTextContent(
      "rice flourOnly Brown Butter Millionaire's Shortbread35 g",
    );
    const boils = screen
      .getAllByTestId("compare-field")
      .find((each) => each.textContent?.startsWith("Boils the caramel"))!;
    expect(within(boils).getAllByRole("link")).toHaveLength(3);
  });

  it("changes size here, and shows what is the same when asked", () => {
    show(<CompareResults outcome={COMPARED} />);
    const size = () => screen.getByTestId("compare-size").textContent;
    expect(size()).toContain("same batch weight");
    fireEvent.click(screen.getByRole("button", { name: "As written" }));
    expect(size()).toContain("Amounts are as each recipe has them.");
    const fields = () => screen.getAllByTestId("compare-field").length;
    const differing = fields();
    fireEvent.click(
      screen.getByRole("checkbox", { name: "Only what differs" }),
    );
    expect(fields()).toBeGreaterThan(differing);
  });

  it("offers the set again, to change", () => {
    show(<CompareResults outcome={COMPARED} />);
    expect(
      screen.getByRole("link", { name: "Change the set" }),
    ).toHaveAttribute(
      "href",
      `/curator?job=compare&r=${sides.map(({ slug }) => slug).join(",")}&of=millionaire%20shortbread`,
    );
  });

  it("says plainly when nothing is from the model", () => {
    show(
      <CompareResults
        outcome={{
          ...COMPARED,
          result: {
            ...COMPARED.result!,
            apart: {},
            shared: [],
            unexplained: "The model couldn't explain these.",
          },
        }}
      />,
    );
    expect(screen.getByTestId("compare-note")).toHaveTextContent(
      "The model couldn't explain these.",
    );
    expect(screen.getAllByTestId("compare-difference").length).toBeGreaterThan(
      5,
    );
  });
});

describe("the Compare job", () => {
  const app = () =>
    show(
      <CuratorApp
        setup={{
          model: "qwen3.5:9b on this machine",
          api: "local",
          search: false,
          newerWebTools: false,
        }}
        people={2}
        maxPrompt={4_000}
        maxTurns={40}
      />,
    );

  it("asks for a dish, as an ask to compare whatever the words say", async () => {
    const posts = stubEditor();
    address.query = "job=compare";
    app();
    fireEvent.change(screen.getByLabelText("What are you after?"), {
      target: { value: "brownies" },
    });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Ask" }));
    });
    expect(posts).toEqual([
      { prompt: "brownies", intent: "compare", hold: true },
    ]);
    expect(pushed).toEqual(["/curator?run=01RUN"]);
  });

  it("opens on recipes picked elsewhere, and starts nothing by itself", async () => {
    const posts = stubEditor();
    address.query =
      "job=compare&r=caramel-slice,millionaires-shortbread,gone&of=caramel%20slice";
    app();
    expect(
      await screen.findByRole("checkbox", { name: names["caramel-slice"] }),
    ).toBeChecked();
    expect(screen.queryByLabelText("What are you after?")).toBeNull();
    expect(screen.getByTestId("compare-picked")).toHaveTextContent(
      "One of them isn't here any more.",
    );
    expect(posts).toEqual([]);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Compare these 2" }));
    });
    await waitFor(() =>
      expect(posts).toEqual([
        {
          prompt: "Compare caramel slice",
          intent: "compare",
          compare: ["caramel-slice", "millionaires-shortbread"],
          hold: true,
        },
      ]),
    );
  });
});
