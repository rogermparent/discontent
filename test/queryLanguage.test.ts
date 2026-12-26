import { describe, expect, it } from "vitest";
import {
  ingredientOptions,
  tagAliasesOf,
  tagCompletionOptions,
} from "recipe-website-common/components/SearchForm/QueryAutocomplete";
import { groupsMatching } from "recipe-website-common/components/SearchForm/groupMatch";
import {
  anyLineMatcher,
  appendFilterTerm,
  completionsAt,
  fieldMatches,
  countFilterTerms,
  cycleTermAt,
  filterTerms,
  filterUsesField,
  groupSearchHref,
  matchesFilter,
  parseQuery,
  positiveTagValues,
  removeFilterTerms,
  removeTermAt,
  replaceSpan,
  rewriteFreeText,
  saysNo,
  tagSearchHref,
  termText,
  toggleTagTerm,
  type FilterableRecipe,
  type FilterNode,
} from "recipe-website-common/components/SearchForm/queryLanguage";

/**
 * A filter with the leaves' `start`/`end` stripped, for the assertions that
 * compare a parsed filter as a *value*.
 *
 * PR 21b put the raw-query span on every leaf so a chip can render and rewrite
 * the atom the user typed. The trade is that AST equality became
 * position-sensitive: `-tag:baked` and `NOT tag:baked` still parse to the same
 * *shape* but no longer to the same object, and every literal below would have
 * to carry two offsets that say nothing about the grammar. Nothing evaluates on
 * the spans — `matchesFilter` ignores them — so the tests that are about the
 * grammar go through here, and the tests that are about the spans assert on them
 * directly.
 */
function spanless(node: FilterNode | undefined): unknown {
  if (!node) return node;
  switch (node.type) {
    case "and":
    case "or":
      return { type: node.type, children: node.children.map(spanless) };
    case "not":
      return { type: "not", child: spanless(node.child) };
    default: {
      const { start: _start, end: _end, ...rest } = node;
      return rest;
    }
  }
}

/** A day at local midnight, matching how `before:`/`after:` parse their operand. */
const day = (year: number, month: number, date: number) =>
  new Date(year, month - 1, date).getTime();

/*
 * `groups` carries slug *and* name per membership, which is what the client
 * decorates the corpus with (22f) — so `group:week-of-may-4` and
 * `group:"week of may"` both reach the same recipes.
 */
const CAKE: FilterableRecipe = {
  name: "Chocolate Truffle Cake",
  date: day(2026, 3, 14),
  description: "A dense flourless chocolate cake with a molten center.",
  ingredients: ["200 g dark chocolate", "4 eggs", "1/2 cup butter"],
  tags: ["dessert", "chocolate"],
  groups: ["week-of-may-4", "Week of May 4"],
  prepTime: 20,
  cookTime: 40,
};

const BRULEE: FilterableRecipe = {
  name: "Crème Brûlée",
  date: day(2025, 1, 5),
  description: "A classic French custard baked slow and low.",
  ingredients: ["2 cups heavy cream", "6 egg yolks"],
  tags: ["dessert", "french"],
  totalTime: 180,
};

const SLAW: FilterableRecipe = {
  name: "Carrot Slaw",
  date: day(2026, 6, 1),
  description: "A bright raw salad dressed with rice vinegar.",
  ingredients: ["4 carrots", "1 tbsp grated ginger"],
  tags: ["salad", "quick"],
  groups: [
    "week-of-may-4",
    "Week of May 4",
    "weeknight-favourites",
    "Weeknight Favourites",
  ],
  prepTime: 10,
};

/** No tags, no times, no description — the filler shape the corpus is full of. */
const PANTRY: FilterableRecipe = {
  name: "Pantry Staple 1",
  date: day(2024, 2, 2),
};

const CORPUS = [CAKE, BRULEE, SLAW, PANTRY];

/** Names of the recipes a whole query keeps, ignoring the free-text half. */
function filtered(raw: string): string[] {
  const { filter } = parseQuery(raw);
  return CORPUS.filter((recipe) => matchesFilter(recipe, filter)).map(
    (recipe) => recipe.name,
  );
}

describe("parseQuery — free text vs typed terms", () => {
  it("passes bare words straight through as free text", () => {
    const parsed = parseQuery("chocolate cake");
    expect(parsed.text).toBe("chocolate cake");
    expect(parsed.filter).toBeUndefined();
    expect(parsed.hasAdvancedSyntax).toBe(false);
  });

  it("splits a mixed query into text and filter", () => {
    const parsed = parseQuery("chocolate cake tag:dessert");
    expect(parsed.text).toBe("chocolate cake");
    expect(spanless(parsed.filter)).toEqual({
      type: "text",
      field: "tag",
      value: "dessert",
    });
    expect(parsed.hasAdvancedSyntax).toBe(true);
  });

  it("treats an unknown prefix as free text, colon and all", () => {
    const parsed = parseQuery("foo:bar");
    expect(parsed.text).toBe("foo:bar");
    expect(parsed.filter).toBeUndefined();
    expect(parsed.hasAdvancedSyntax).toBe(false);
  });

  it("keeps a quoted value with spaces in one term", () => {
    const parsed = parseQuery('tag:"slow cooker"');
    expect(parsed.text).toBe("");
    expect(spanless(parsed.filter)).toEqual({
      type: "text",
      field: "tag",
      value: "slow cooker",
    });
  });

  it("keeps a quoted colon out of the operator position", () => {
    const parsed = parseQuery('"pasta: the sequel"');
    expect(parsed.text).toBe("pasta: the sequel");
    expect(parsed.filter).toBeUndefined();
  });

  it("folds accents off the operand", () => {
    expect(spanless(parseQuery("tag:Crème").filter)).toEqual({
      type: "text",
      field: "tag",
      value: "creme",
    });
  });

  it("is case-insensitive about field names", () => {
    expect(spanless(parseQuery("TAG:dessert").filter)).toEqual({
      type: "text",
      field: "tag",
      value: "dessert",
    });
  });
});

describe("parseQuery — a + before a filter joins atoms (51)", () => {
  it("reads ingredient:cranberry+tag:dessert as two terms, the way spaces do", () => {
    const joined = parseQuery(
      "ingredient:cranberry+tag:dessert+tag:thanksgiving",
    );
    const spaced = parseQuery(
      "ingredient:cranberry tag:dessert tag:thanksgiving",
    );
    expect(spanless(joined.filter)).toEqual(spanless(spaced.filter));
    expect(joined.text).toBe("");
  });

  it("joins free text to a filter and keeps a negation", () => {
    const parsed = parseQuery("cranberry+-tag:side");
    expect(parsed.text).toBe("cranberry");
    expect(spanless(parsed.filter)).toEqual(
      spanless(parseQuery("cranberry -tag:side").filter),
    );
  });

  it("leaves any other + inside the word", () => {
    expect(parseQuery("c++ tag:dessert").text).toBe("c++");
    expect(parseQuery("salt+pepper").text).toBe("salt+pepper");
    expect(parseQuery("salt+foo:bar").text).toBe("salt+foo:bar");
  });
});

describe("the source: field (27d)", () => {
  const imbibe: FilterableRecipe = {
    name: "Last Word (Imbibe)",
    sourceName: "Imbibe",
    sourceHost: "imbibemagazine.com",
  };
  const couple: FilterableRecipe = {
    name: "Margarita (A Couple Cooks)",
    sourceName: "A Couple Cooks",
    sourceHost: "acouplecooks.com",
  };
  const house: FilterableRecipe = { name: "House Negroni" };
  const names = (raw: string) => {
    const { filter } = parseQuery(raw);
    return [imbibe, couple, house]
      .filter((recipe) => matchesFilter(recipe, filter))
      .map((recipe) => recipe.name);
  };

  it("parses as a typed text leaf", () => {
    expect(spanless(parseQuery("source:imbibe").filter)).toEqual({
      type: "text",
      field: "source",
      value: "imbibe",
    });
  });

  it("matches the label or the host, at a word start", () => {
    expect(names("source:imbibe")).toEqual(["Last Word (Imbibe)"]);
    expect(names("source:acouplecooks")).toEqual([
      "Margarita (A Couple Cooks)",
    ]);
    expect(names("source:cooks")).toEqual(["Margarita (A Couple Cooks)"]);
    expect(names('source:"a couple"')).toEqual(["Margarita (A Couple Cooks)"]);
  });

  it("negates, and a recipe with no source is never a match", () => {
    expect(names("-source:imbibe")).toEqual([
      "Margarita (A Couple Cooks)",
      "House Negroni",
    ]);
    expect(names("source:house")).toEqual([]);
  });

  it("is not something a bare negated word reaches", () => {
    /* `-imbibe` is about the recipe's own words; the name says Imbibe. */
    expect(names("-imbibe")).toEqual([
      "Margarita (A Couple Cooks)",
      "House Negroni",
    ]);
    expect(names("-cooks")).toEqual(["Last Word (Imbibe)", "House Negroni"]);
  });
});

describe("parseQuery — the group: field", () => {
  it("parses a group term as an ordinary text leaf", () => {
    const parsed = parseQuery("group:weeknight-favourites");
    expect(parsed.text).toBe("");
    expect(spanless(parsed.filter)).toEqual({
      type: "text",
      field: "group",
      value: "weeknight-favourites",
    });
    expect(parsed.hasAdvancedSyntax).toBe(true);
  });

  it("negates with the short form and the long one alike", () => {
    const negated = {
      type: "not",
      child: {
        type: "text",
        field: "group",
        value: "weeknight-favourites",
      },
    };
    expect(spanless(parseQuery("-group:weeknight-favourites").filter)).toEqual(
      negated,
    );
    expect(
      spanless(parseQuery("NOT group:weeknight-favourites").filter),
    ).toEqual(negated);
  });

  it("keeps free text beside a group term", () => {
    const parsed = parseQuery("chocolate group:week-of-may-4");
    expect(parsed.text).toBe("chocolate");
    expect(spanless(parsed.filter)).toEqual({
      type: "text",
      field: "group",
      value: "week-of-may-4",
    });
  });
});

describe("parseQuery — booleans, grouping and negation", () => {
  it("implies AND between adjacent terms", () => {
    expect(spanless(parseQuery("tag:dessert tag:chocolate").filter)).toEqual({
      type: "and",
      children: [
        { type: "text", field: "tag", value: "dessert" },
        { type: "text", field: "tag", value: "chocolate" },
      ],
    });
  });

  it("accepts an explicit AND for the same result", () => {
    expect(
      spanless(parseQuery("tag:dessert AND tag:chocolate").filter),
    ).toEqual(spanless(parseQuery("tag:dessert tag:chocolate").filter));
  });

  it("binds OR looser than the implicit AND", () => {
    expect(spanless(parseQuery("tag:a tag:b OR tag:c").filter)).toEqual({
      type: "or",
      children: [
        {
          type: "and",
          children: [
            { type: "text", field: "tag", value: "a" },
            { type: "text", field: "tag", value: "b" },
          ],
        },
        { type: "text", field: "tag", value: "c" },
      ],
    });
  });

  it("lets parentheses override that precedence", () => {
    expect(spanless(parseQuery("tag:a (tag:b OR tag:c)").filter)).toEqual({
      type: "and",
      children: [
        { type: "text", field: "tag", value: "a" },
        {
          type: "or",
          children: [
            { type: "text", field: "tag", value: "b" },
            { type: "text", field: "tag", value: "c" },
          ],
        },
      ],
    });
  });

  it("reads -field:value and NOT field:value the same way", () => {
    const dash = spanless(parseQuery("-tag:baked").filter);
    expect(dash).toEqual({
      type: "not",
      child: { type: "text", field: "tag", value: "baked" },
    });
    expect(spanless(parseQuery("NOT tag:baked").filter)).toEqual(dash);
  });

  it("turns a negated bare word into an all-fields exclusion, not free text", () => {
    const parsed = parseQuery("-chocolate");
    expect(parsed.text).toBe("");
    expect(spanless(parsed.filter)).toEqual({
      type: "not",
      child: { type: "text", field: "any", value: "chocolate" },
    });
    expect(parsed.hasAdvancedSyntax).toBe(true);
  });

  it("does not mistake an interior hyphen for a negation", () => {
    expect(parseQuery("slow-cooked").text).toBe("slow-cooked");
  });

  it("parses the locked example shape", () => {
    const parsed = parseQuery(
      "tag:dessert (ingredient:molasses OR ingredient:chocolate)",
    );
    expect(parsed.text).toBe("");
    expect(spanless(parsed.filter)).toEqual({
      type: "and",
      children: [
        { type: "text", field: "tag", value: "dessert" },
        {
          type: "or",
          children: [
            { type: "text", field: "ingredient", value: "molasses" },
            { type: "text", field: "ingredient", value: "chocolate" },
          ],
        },
      ],
    });
  });
});

describe("parseQuery — comparisons and dates", () => {
  it("parses each comparison operator", () => {
    expect(spanless(parseQuery("time:<30").filter)).toEqual({
      type: "time",
      op: "<",
      minutes: 30,
    });
    expect(spanless(parseQuery("time:>=90").filter)).toEqual({
      type: "time",
      op: ">=",
      minutes: 90,
    });
  });

  it("reads a bare duration as 'or less'", () => {
    expect(spanless(parseQuery("time:30").filter)).toEqual({
      type: "time",
      op: "<=",
      minutes: 30,
    });
  });

  it("parses before:/after: as local midnight", () => {
    expect(spanless(parseQuery("before:2026-01-01").filter)).toEqual({
      type: "date",
      field: "before",
      timestamp: day(2026, 1, 1),
    });
  });

  it("drops an unparseable operand rather than failing the query", () => {
    expect(parseQuery("cake time:soon").filter).toBeUndefined();
    expect(parseQuery("cake before:yesterday").text).toBe("cake");
    expect(parseQuery("before:2026-13-40").filter).toBeUndefined();
  });
});

/**
 * Every shape a query passes through while it is being typed. Module-scoped
 * because PR 21c sweeps the same list at every caret each fragment has — the
 * inputs that break a parser are the inputs that break a completion.
 */
const FRAGMENTS = [
  "",
  " ",
  "tag:",
  "tag: ",
  "time:<",
  "time:",
  "-",
  "(",
  ")",
  "((",
  "cake (",
  "(ingredient:beef OR",
  "tag:a OR",
  "OR tag:a",
  "AND",
  "NOT",
  'tag:"slow coo',
  "cake )stray(",
];

describe("parseQuery — half-typed input never throws or blanks", () => {
  it.each(FRAGMENTS)("survives %j", (fragment) => {
    expect(() => parseQuery(fragment)).not.toThrow();
    const parsed = parseQuery(fragment);
    expect(() =>
      CORPUS.map((r) => matchesFilter(r, parsed.filter)),
    ).not.toThrow();
  });

  it("keeps the typed half of a dangling group working", () => {
    expect(filtered("(ingredient:beef OR")).toEqual([]);
    expect(filtered("(tag:dessert OR")).toEqual([
      "Chocolate Truffle Cake",
      "Crème Brûlée",
    ]);
  });

  it("drops a known field with no operand yet, rather than searching for it", () => {
    // `tag:` is a filter one keystroke from existing. Passing it on as free
    // text would search for the literal word "tag" and blank the page.
    const parsed = parseQuery("cake tag:");
    expect(parsed.filter).toBeUndefined();
    expect(parsed.text).toBe("cake");
    expect(parseQuery("time:<").text).toBe("");
    expect(parseQuery("time:<").filter).toBeUndefined();
  });

  it("still keeps an unknown prefix's whole atom as free text", () => {
    expect(parseQuery("cake foo:").text).toBe("cake foo:");
  });
});

describe("matchesFilter", () => {
  it("matches tags, prefix-first, accent-insensitively", () => {
    expect(filtered("tag:dessert")).toEqual([
      "Chocolate Truffle Cake",
      "Crème Brûlée",
    ]);
    expect(filtered("tag:fren")).toEqual(["Crème Brûlée"]);
  });

  it("matches ingredients within a line", () => {
    expect(filtered("ingredient:ginger")).toEqual(["Carrot Slaw"]);
    expect(filtered("ingredient:egg")).toEqual([
      "Chocolate Truffle Cake",
      "Crème Brûlée",
    ]);
  });

  it("matches name and description separately", () => {
    expect(filtered("name:carrot")).toEqual(["Carrot Slaw"]);
    // "chocolate" is in the cake's name *and* description; "flourless" only the
    // description — so description: is doing its own work here.
    expect(filtered("description:flourless")).toEqual([
      "Chocolate Truffle Cake",
    ]);
    expect(filtered("name:flourless")).toEqual([]);
  });

  it("combines terms with AND, OR and NOT", () => {
    expect(filtered("tag:dessert -tag:chocolate")).toEqual(["Crème Brûlée"]);
    expect(filtered("tag:salad OR tag:french")).toEqual([
      "Crème Brûlée",
      "Carrot Slaw",
    ]);
    expect(
      filtered("tag:dessert (ingredient:yolks OR ingredient:butter)"),
    ).toEqual(["Chocolate Truffle Cake", "Crème Brûlée"]);
  });

  it("compares durations, summing prep + cook when totalTime is absent", () => {
    // Cake is 20 + 40; Slaw is prep-only at 10; Brûlée carries totalTime: 180.
    expect(filtered("time:<30")).toEqual(["Carrot Slaw"]);
    expect(filtered("time:60")).toEqual([
      "Chocolate Truffle Cake",
      "Carrot Slaw",
    ]);
    expect(filtered("time:>120")).toEqual(["Crème Brûlée"]);
  });

  it("never counts a recipe with no timing data as fast", () => {
    expect(filtered("time:<10000")).not.toContain("Pantry Staple 1");
  });

  it("bounds by date, excluding the named day on both sides", () => {
    expect(filtered("before:2026-01-01")).toEqual([
      "Crème Brûlée",
      "Pantry Staple 1",
    ]);
    expect(filtered("after:2026-03-14")).toEqual(["Carrot Slaw"]);
    expect(filtered("after:2026-01-01 before:2026-06-01")).toEqual([
      "Chocolate Truffle Cake",
    ]);
  });

  it("excludes across every field for a negated bare word", () => {
    // "chocolate" is a tag, a name word and an ingredient — all have to go.
    expect(filtered("-chocolate")).toEqual([
      "Crème Brûlée",
      "Carrot Slaw",
      "Pantry Staple 1",
    ]);
  });

  it("matches a group by slug or by name, prefix-first", () => {
    expect(filtered("group:week-of-may-4")).toEqual([
      "Chocolate Truffle Cake",
      "Carrot Slaw",
    ]);
    // The name half of the membership, and a prefix of it.
    expect(filtered("group:weeknight")).toEqual(["Carrot Slaw"]);
    expect(filtered('group:"week of may"')).toEqual([
      "Chocolate Truffle Cake",
      "Carrot Slaw",
    ]);
  });

  it("negates a group term, and composes it with another field", () => {
    expect(filtered("-group:weeknight-favourites")).toEqual([
      "Chocolate Truffle Cake",
      "Crème Brûlée",
      "Pantry Staple 1",
    ]);
    expect(filtered("group:week-of-may-4 tag:salad")).toEqual(["Carrot Slaw"]);
  });

  /*
   * The rule that keeps membership from leaking into ordinary search: a bare
   * word reads a recipe's own text, never the groups it happens to sit in.
   * "Weeknight Favourites" is a group name and appears nowhere on Carrot Slaw,
   * so excluding the word must not exclude the recipe.
   */
  it("never matches through a group for a bare word", () => {
    expect(filtered("-weeknight")).toEqual([
      "Chocolate Truffle Cake",
      "Crème Brûlée",
      "Carrot Slaw",
      "Pantry Staple 1",
    ]);
  });

  it("drops an unconstrained OR operand instead of widening to everything", () => {
    // Free text can't be evaluated here — the engine already applied it — so the
    // tag is the only operand that can constrain the set.
    expect(filtered("(tag:salad OR chocolate)")).toEqual(["Carrot Slaw"]);
  });
});

describe("positiveTagValues / countFilterTerms", () => {
  it("reports the tags a query selects", () => {
    expect(positiveTagValues(parseQuery("tag:a tag:b").filter)).toEqual([
      "a",
      "b",
    ]);
    expect(positiveTagValues(parseQuery("(tag:a OR tag:b)").filter)).toEqual([
      "a",
      "b",
    ]);
  });

  it("does not count an excluded tag as selected", () => {
    expect(positiveTagValues(parseQuery("tag:a -tag:b").filter)).toEqual(["a"]);
  });

  it("counts leaf terms, not operators", () => {
    expect(countFilterTerms(parseQuery("cake").filter)).toBe(0);
    expect(
      countFilterTerms(parseQuery("tag:a (tag:b OR tag:c) -time:<30").filter),
    ).toBe(4);
  });
});

/*
 * `filterUsesField` decides whether the client fetches `/search/ingredients`
 * (F4a). Getting it wrong is silent in both directions: too eager and every
 * page load pays for 199 KiB it does not need, too shy and an `ingredient:`
 * filter evaluates against recipes that have no ingredients loaded and reports
 * an empty result set as if it were the truth.
 */
describe("filterUsesField", () => {
  const usesIngredient = (query: string) =>
    filterUsesField(parseQuery(query).filter, "ingredient");

  it("finds a typed term for the field", () => {
    expect(usesIngredient("ingredient:beef")).toBe(true);
  });

  it("is false for a query that needs nothing", () => {
    expect(usesIngredient("chocolate cake")).toBe(false);
    expect(usesIngredient("tag:dessert")).toBe(false);
    expect(usesIngredient("time:<30 before:2024-01-01")).toBe(false);
  });

  /*
   * The one that matters. A negated bare word binds to `"any"`, and
   * `matchesFilter`'s `"any"` arm checks ingredients — so treating `"any"` as
   * ingredient-free would leave the document unfetched and let `-chocolate`
   * quietly keep the very recipes it is there to exclude.
   */
  it("treats a bare negation's `any` field as reading every field", () => {
    expect(spanless(parseQuery("-chocolate").filter)).toEqual({
      type: "not",
      child: { type: "text", field: "any", value: "chocolate" },
    });
    expect(usesIngredient("-chocolate")).toBe(true);
    expect(filterUsesField(parseQuery("-chocolate").filter, "tag")).toBe(true);
  });

  /*
   * Unlike `positiveTagValues`, this descends into `not`: an exclusion still
   * reads the field it excludes on.
   */
  it("descends into not, and, and or", () => {
    expect(usesIngredient("-ingredient:beef")).toBe(true);
    expect(usesIngredient("tag:dessert ingredient:beef")).toBe(true);
    expect(usesIngredient("(tag:a OR ingredient:beef)")).toBe(true);
    expect(usesIngredient("tag:a -(tag:b AND ingredient:beef)")).toBe(true);
    expect(usesIngredient("tag:a -(tag:b AND name:cake)")).toBe(false);
  });

  it("is false for an absent filter", () => {
    expect(filterUsesField(undefined, "ingredient")).toBe(false);
  });

  /*
   * The same gate, for the group document `/search/groups` serves (22f). The
   * `"any"` case reports true here as it does for every text field — a false
   * negative would show `group:` results before the document lands, and the
   * cost of the false positive is one already-fetched query being awaited.
   */
  it("reports whether a query reads group membership", () => {
    const usesGroup = (query: string) =>
      filterUsesField(parseQuery(query).filter, "group");
    expect(usesGroup("group:weeknight-favourites")).toBe(true);
    expect(usesGroup("-group:weeknight-favourites")).toBe(true);
    expect(usesGroup("tag:dessert (group:x OR tag:y)")).toBe(true);
    expect(usesGroup("tag:dessert time:<30")).toBe(false);
    expect(usesGroup("chocolate cake")).toBe(false);
    expect(usesGroup("-chocolate")).toBe(true);
  });

  /* The non-text nodes report only their own field. */
  it("matches comparison and date nodes on their own field", () => {
    expect(filterUsesField(parseQuery("time:<30").filter, "time")).toBe(true);
    expect(filterUsesField(parseQuery("time:<30").filter, "before")).toBe(
      false,
    );
    expect(
      filterUsesField(parseQuery("before:2024-01-01").filter, "before"),
    ).toBe(true);
    expect(
      filterUsesField(parseQuery("before:2024-01-01").filter, "after"),
    ).toBe(false);
  });
});

describe("groupSearchHref", () => {
  /*
   * A `?q=` query rather than a path, unlike `tagSearchHref` — there is no
   * pre-baked page for a group's members, and the point of the link is that the
   * reader can go on editing the query it lands in.
   */
  it("links to a group-narrowed search", () => {
    expect(groupSearchHref("weeknight-favourites")).toBe(
      "/search?q=group%3Aweeknight-favourites",
    );
  });

  it("quotes a value that would tokenize as several atoms", () => {
    expect(groupSearchHref("week of may 4")).toBe(
      "/search?q=group%3A%22week%20of%20may%204%22",
    );
  });

  it("round-trips through the parser", () => {
    const href = groupSearchHref("weeknight-favourites");
    const query = decodeURIComponent(href.slice("/search?q=".length));
    expect(spanless(parseQuery(query).filter)).toEqual({
      type: "text",
      field: "group",
      value: "weeknight-favourites",
    });
  });
});

describe("query rewrites", () => {
  it("adds a tag term to an empty query", () => {
    expect(toggleTagTerm("", "dessert")).toBe("tag:dessert");
  });

  it("appends without disturbing existing free text", () => {
    expect(toggleTagTerm("chocolate cake", "dessert")).toBe(
      "chocolate cake tag:dessert",
    );
  });

  it("removes the term it previously added", () => {
    expect(toggleTagTerm("chocolate cake tag:dessert", "dessert")).toBe(
      "chocolate cake",
    );
  });

  it("round-trips", () => {
    const once = toggleTagTerm("cake", "dessert");
    expect(toggleTagTerm(once, "dessert")).toBe("cake");
  });

  it("quotes a tag with spaces, and finds it again", () => {
    const added = toggleTagTerm("", "slow cooker");
    expect(added).toBe('tag:"slow cooker"');
    expect(spanless(parseQuery(added).filter)).toEqual({
      type: "text",
      field: "tag",
      value: "slow cooker",
    });
    expect(toggleTagTerm(added, "slow cooker")).toBe("");
  });

  it("matches exactly when toggling, unlike evaluation's prefix rule", () => {
    // `tag:b` *matches* "baked" when filtering, but the "baked" chip is not the
    // thing that put `tag:b` there, so toggling adds rather than removes.
    expect(toggleTagTerm("tag:b", "baked")).toBe("tag:b tag:baked");
  });

  it("takes the long-hand NOT away with the term it negated", () => {
    expect(removeFilterTerms("cake NOT tag:baked", "tag")).toBe("cake");
    expect(removeFilterTerms("cake -tag:baked", "tag")).toBe("cake");
  });

  it("clears one field and leaves the rest of the query alone", () => {
    expect(removeFilterTerms("chocolate tag:a time:<30 tag:b", "tag")).toBe(
      "chocolate time:<30",
    );
  });

  it("clears every typed term when no field is named", () => {
    expect(removeFilterTerms("chocolate tag:a time:<30")).toBe("chocolate");
  });

  it("tidies the parentheses and operators a removal orphans", () => {
    expect(removeFilterTerms("cake (tag:a OR tag:b)", "tag")).toBe("cake");
    expect(removeFilterTerms("(tag:a OR tag:b) time:<30", "tag")).toBe(
      "time:<30",
    );
  });

  it("is a no-op on a query with nothing to remove", () => {
    expect(removeFilterTerms("chocolate cake", "tag")).toBe("chocolate cake");
  });
});

describe("tagSearchHref", () => {
  /*
   * Points at the pre-baked `/tags/<slug>` page since F8, not at
   * `/search?q=tag:<tag>`. The old destination needed the client search bundle
   * and the whole corpus to render anything, and could not be indexed.
   */
  it("links to the tag's static page", () => {
    expect(tagSearchHref("dessert")).toBe("/tags/dessert");
  });

  it("slugifies a tag that cannot be a path segment", () => {
    expect(tagSearchHref("slow cooker")).toBe("/tags/slow-cooker");
    expect(tagSearchHref("Half & Half")).toBe("/tags/half-and-half");
  });

  /*
   * The query language still parses `tag:` terms — `/search` remains a
   * first-class surface, and the palette and search field both emit them. Only
   * the *chip destination* moved.
   */
  it("leaves the query language's own tag terms alone", () => {
    expect(spanless(parseQuery('tag:"slow cooker"').filter)).toEqual({
      type: "text",
      field: "tag",
      value: "slow cooker",
    });
  });
});

// --- PR 21b: spans on the leaves, and the rewrites keyed on them -------------

/** The one term in a single-term query, with its span. */
function onlyTerm(raw: string) {
  const terms = filterTerms(parseQuery(raw).filter);
  expect(terms).toHaveLength(1);
  return terms[0];
}

/** Cycle a single-term query once, re-deriving the handle from the string. */
function cycleOnce(raw: string): string {
  return cycleTermAt(raw, onlyTerm(raw));
}

describe("filterTerms — the leaves a chip line draws", () => {
  it("returns every leaf in the order it was typed", () => {
    const raw = "chocolate tag:dessert -tag:baked time:<30";
    const terms = filterTerms(parseQuery(raw).filter);
    expect(terms.map((term) => termText(raw, term))).toEqual([
      "tag:dessert",
      "-tag:baked",
      "time:<30",
    ]);
  });

  it("keeps source order through parentheses", () => {
    const raw = "tag:dessert (ingredient:molasses OR ingredient:chocolate)";
    expect(
      filterTerms(parseQuery(raw).filter).map((term) => termText(raw, term)),
    ).toEqual(["tag:dessert", "ingredient:molasses", "ingredient:chocolate"]);
  });

  it("reports an exclusion as negated, however it was written", () => {
    expect(onlyTerm("-tag:baked").negated).toBe(true);
    expect(onlyTerm("NOT tag:baked").negated).toBe(true);
    expect(onlyTerm("tag:baked").negated).toBe(false);
    // A negated bare word is an exclusion too — the `any` field.
    expect(onlyTerm("-chocolate").negated).toBe(true);
    // Two negations cancel, because the walk counts them rather than latching.
    expect(onlyTerm("NOT -tag:baked").negated).toBe(false);
  });

  it("offers no chip for anything that does not narrow the results", () => {
    // A known field with no operand (judgement call (a)) is dropped by the
    // tokenizer, so there is nothing to draw and nothing claiming to filter.
    expect(filterTerms(parseQuery("cake tag:").filter)).toEqual([]);
    expect(filterTerms(parseQuery("time:<").filter)).toEqual([]);
    // An OR's unconstrained operand (judgement call (c)) likewise: one chip, for
    // the half that is actually evaluated.
    const raw = "tag:a OR chocolate";
    expect(
      filterTerms(parseQuery(raw).filter).map((term) => termText(raw, term)),
    ).toEqual(["tag:a"]);
  });

  it("counts the same leaves the ticker counts", () => {
    const raw = "tag:a (tag:b OR tag:c) -time:<30";
    const { filter } = parseQuery(raw);
    expect(filterTerms(filter)).toHaveLength(countFilterTerms(filter));
  });
});

describe("term spans — raw.slice(start, end) is what the user typed", () => {
  it("renders the text typed, not the folded value it parsed to", () => {
    // The reason chips read the span and not the payload: `value` is pre-folded,
    // so a chip built from it would show `tag:creme` to someone who typed
    // `tag:Crème`.
    const raw = "tag:Crème";
    const term = onlyTerm(raw);
    expect(term.node).toMatchObject({ value: "creme" });
    expect(termText(raw, term)).toBe("tag:Crème");
  });

  it("keeps the quotes inside the span and out of the value", () => {
    const raw = 'tag:"slow cooker"';
    const term = onlyTerm(raw);
    expect(term.node).toMatchObject({ value: "slow cooker" });
    expect(termText(raw, term)).toBe('tag:"slow cooker"');
  });

  it("includes a leading dash, so an exclusion reads as one", () => {
    expect(termText("-tag:baked", onlyTerm("-tag:baked"))).toBe("-tag:baked");
    // Long-hand `NOT` is a separate token, so it is *not* in the span — which is
    // why a chip has to be told `negated` rather than reading the text.
    expect(termText("NOT tag:baked", onlyTerm("NOT tag:baked"))).toBe(
      "tag:baked",
    );
  });

  it("spans a comparison and a date whole", () => {
    expect(termText("time:<30", onlyTerm("time:<30"))).toBe("time:<30");
    expect(termText("before:2026-01-01", onlyTerm("before:2026-01-01"))).toBe(
      "before:2026-01-01",
    );
  });

  it("stays inside the string for every half-typed fragment", () => {
    const fragments = [
      "",
      " ",
      "tag:",
      "time:<",
      "-",
      "(",
      "cake (",
      "(ingredient:beef OR",
      "tag:a OR",
      'tag:"slow coo',
      "cake )stray( tag:a",
      "-chocolate",
    ];
    for (const raw of fragments) {
      for (const term of filterTerms(parseQuery(raw).filter)) {
        expect(term.start).toBeGreaterThanOrEqual(0);
        expect(term.end).toBeLessThanOrEqual(raw.length);
        expect(term.end).toBeGreaterThan(term.start);
      }
    }
  });
});

describe("removeTermAt — one chip's ×", () => {
  it("removes the term it points at and nothing else", () => {
    const raw = "chocolate tag:dessert time:<30";
    const [tag] = filterTerms(parseQuery(raw).filter);
    expect(removeTermAt(raw, tag)).toBe("chocolate time:<30");
  });

  it("takes a long-hand NOT with the term it negated", () => {
    const raw = "cake NOT tag:baked";
    expect(removeTermAt(raw, onlyTerm(raw))).toBe("cake");
    expect(removeTermAt("cake -tag:baked", onlyTerm("cake -tag:baked"))).toBe(
      "cake",
    );
  });

  it("tidies the parentheses and operators the removal orphans", () => {
    const raw = "tag:a (tag:b OR tag:c)";
    const terms = filterTerms(parseQuery(raw).filter);
    const once = removeTermAt(raw, terms[1]);
    expect(once).toBe("tag:a (tag:c)");
    // Re-derived from the *new* string, which is the only handle that exists.
    const twice = removeTermAt(once, filterTerms(parseQuery(once).filter)[1]);
    expect(twice).toBe("tag:a");
  });

  it("edits the copy it points at when a query names one term twice", () => {
    const raw = "tag:dessert time:<30 tag:dessert";
    const terms = filterTerms(parseQuery(raw).filter);
    expect(terms).toHaveLength(3);
    expect(removeTermAt(raw, terms[0])).toBe("time:<30 tag:dessert");
    expect(removeTermAt(raw, terms[2])).toBe("tag:dessert time:<30");
  });

  it("does nothing when the term is not where it says it is", () => {
    // A handle from a longer query, applied to a shorter one: no token spans
    // those offsets, so there is nothing to edit.
    const stale = filterTerms(parseQuery("tag:a tag:b").filter)[1];
    expect(removeTermAt("tag:a", stale)).toBe("tag:a");
    // Same span, different term: `time:<30` and `tag:abcd` are both 0–8, so the
    // span alone would be a coincidence away from editing the wrong thing.
    const timeTerm = onlyTerm("time:<30");
    expect(removeTermAt("tag:abcd", timeTerm)).toBe("tag:abcd");
  });
});

describe("cycleTermAt — the chip body", () => {
  it("flips a text term between include and exclude", () => {
    expect(cycleOnce("tag:dessert")).toBe("-tag:dessert");
    expect(cycleOnce("-tag:dessert")).toBe("tag:dessert");
  });

  it("normalises a long-hand NOT instead of double-negating it", () => {
    expect(cycleOnce("NOT tag:baked")).toBe("tag:baked");
  });

  it("preserves quoting across a flip", () => {
    expect(cycleOnce('tag:"slow cooker"')).toBe('-tag:"slow cooker"');
    expect(cycleOnce('-tag:"slow cooker"')).toBe('tag:"slow cooker"');
  });

  it("de-negating a bare word hands it back to free text", () => {
    // `-choc` is the one term whose chip disappears when cycled: positive bare
    // words are free text and never reach the AST.
    const next = cycleOnce("-choc");
    expect(next).toBe("choc");
    expect(parseQuery(next).text).toBe("choc");
    expect(filterTerms(parseQuery(next).filter)).toEqual([]);
  });

  it("walks time: through all four comparisons and back", () => {
    const first = cycleOnce("time:<30");
    const second = cycleOnce(first);
    const third = cycleOnce(second);
    const fourth = cycleOnce(third);
    expect([first, second, third, fourth]).toEqual([
      "time:<=30",
      "time:>30",
      "time:>=30",
      "time:<30",
    ]);
  });

  it("starts a bare duration from the operator it parses as", () => {
    // `time:30` *is* `<=`, so the next step is `>` — not `<`, which would
    // tighten a bound the user never typed.
    expect(cycleOnce("time:30")).toBe("time:>30");
  });

  it("swaps before: and after:, the only two operators a date has", () => {
    expect(cycleOnce("before:2026-01-01")).toBe("after:2026-01-01");
    expect(cycleOnce("after:2026-01-01")).toBe("before:2026-01-01");
  });

  it("never removes anything, so two cycles are the identity", () => {
    for (const raw of [
      "tag:dessert",
      "-tag:baked",
      'tag:"slow cooker"',
      "before:2026-01-01",
      "chocolate tag:dessert time:<30",
    ]) {
      const once = cycleTermAt(raw, filterTerms(parseQuery(raw).filter)[0]);
      const twice = cycleTermAt(once, filterTerms(parseQuery(once).filter)[0]);
      expect(twice).toBe(raw);
      expect(filterTerms(parseQuery(once).filter)).toHaveLength(
        filterTerms(parseQuery(raw).filter).length,
      );
    }
  });

  it("leaves the rest of the query alone", () => {
    const raw = "chocolate tag:dessert (tag:a OR tag:b) time:<30";
    const terms = filterTerms(parseQuery(raw).filter);
    expect(cycleTermAt(raw, terms[2])).toBe(
      "chocolate tag:dessert (tag:a OR -tag:b) time:<30",
    );
  });

  it("does nothing on a stale handle, like removal", () => {
    const stale = filterTerms(parseQuery("tag:a tag:b").filter)[1];
    expect(cycleTermAt("tag:a", stale)).toBe("tag:a");
  });
});

describe("appendFilterTerm — what a palette row inserts", () => {
  it("appends a whole term to an empty or a live query", () => {
    expect(appendFilterTerm("", "tag", "dessert")).toBe("tag:dessert");
    expect(appendFilterTerm("chocolate", "tag", "dessert")).toBe(
      "chocolate tag:dessert",
    );
    expect(appendFilterTerm("chocolate ", "tag", "dessert")).toBe(
      "chocolate tag:dessert",
    );
  });

  it("quotes an operand that would tokenize as several atoms", () => {
    const added = appendFilterTerm("", "tag", "slow cooker");
    expect(added).toBe('tag:"slow cooker"');
    expect(spanless(parseQuery(added).filter)).toEqual({
      type: "text",
      field: "tag",
      value: "slow cooker",
    });
  });

  it("appends a bare field without blanking the page", () => {
    // The row that offers a field rather than a term. 21a's judgement call (a)
    // is what makes it safe: the fragment is dropped, so the result set the user
    // is looking at is exactly the one they keep while they type the operand.
    expect(appendFilterTerm("chocolate", "tag")).toBe("chocolate tag:");
    expect(appendFilterTerm("", "time")).toBe("time:");
    const parsed = parseQuery("chocolate tag:");
    expect(parsed.text).toBe("chocolate");
    expect(parsed.filter).toBeUndefined();
    expect(parsed.hasAdvancedSyntax).toBe(false);
  });
});

/**
 * PR 21c. `completionsAt` is a caret-keyed read of the raw query and
 * `replaceSpan` is how a suggestion is accepted; between them they are the
 * whole of what the suggestion list knows about the language.
 *
 * The caret is written into each query as `|` — an offset argument beside a
 * string literal is unreadable at this density, and every case here is about
 * exactly where the caret sits.
 */
describe("completionsAt — what the caret is in the middle of", () => {
  function at(marked: string) {
    const caret = marked.indexOf("|");
    return completionsAt(marked.replace("|", ""), caret);
  }

  it("reads a bare word as a field name being typed", () => {
    expect(at("ta|")).toEqual({
      kind: "field",
      prefix: "ta",
      span: { start: 0, end: 2 },
    });
  });

  it("matches on what is typed but replaces the whole word", () => {
    // The `g` is not part of the prefix — from the caret's point of view it has
    // not been typed — but accepting has to consume it, or `tag:` lands as
    // `tag:g`.
    expect(at("ta|g")).toEqual({
      kind: "field",
      prefix: "ta",
      span: { start: 0, end: 3 },
    });
  });

  it("turns into an operand the instant the colon is passed", () => {
    // The moment the tokenizer throws the atom away (judgement call (a)) is
    // exactly the moment this has the most to say.
    expect(at("tag:|")).toEqual({
      kind: "operand",
      field: "tag",
      prefix: "",
      span: { start: 0, end: 4 },
    });
    expect(at("tag:des|")).toEqual({
      kind: "operand",
      field: "tag",
      prefix: "des",
      span: { start: 0, end: 7 },
    });
  });

  it("keeps the operand when the caret is back in the field name", () => {
    // The span stops at the colon, so accepting `tag:` over `ta|g:dessert`
    // leaves the operand where it was.
    expect(at("ta|g:dessert")).toEqual({
      kind: "field",
      prefix: "ta",
      span: { start: 0, end: 4 },
    });
  });

  it("offers nothing for an unknown prefix's operand (rule 1)", () => {
    expect(at("foo:|")).toBeUndefined();
    expect(at("foo:ba|")).toBeUndefined();
  });

  it("reads inside a quoted operand, quotes stripped", () => {
    expect(at('tag:"slow coo|')).toEqual({
      kind: "operand",
      field: "tag",
      prefix: "slow coo",
      span: { start: 0, end: 13 },
    });
    expect(at('tag:"slow cooker"|')).toEqual({
      kind: "operand",
      field: "tag",
      prefix: "slow cooker",
      span: { start: 0, end: 17 },
    });
  });

  it("leaves a negation outside the span", () => {
    // Nothing for the caller to strip and re-apply: replacing the span keeps
    // the `-` exactly where it was.
    expect(at("-tag:des|")).toEqual({
      kind: "operand",
      field: "tag",
      prefix: "des",
      span: { start: 1, end: 8 },
    });
    expect(at("-ta|")).toEqual({
      kind: "field",
      prefix: "ta",
      span: { start: 1, end: 3 },
    });
  });

  it("completes the atom the caret is in, not the one beside it", () => {
    expect(at("tag:dessert ingredient:choc|")).toEqual({
      kind: "operand",
      field: "ingredient",
      prefix: "choc",
      span: { start: 12, end: 27 },
    });
    expect(at("(tag:des| OR tag:baked)")).toEqual({
      kind: "operand",
      field: "tag",
      prefix: "des",
      span: { start: 1, end: 8 },
    });
  });

  it("offers nothing where nothing has been typed", () => {
    expect(at("|")).toBeUndefined(); // an empty field
    expect(at("|tag:dessert")).toBeUndefined(); // resting before the atom
    expect(at("tag:dessert | cake")).toBeUndefined(); // in the whitespace
    expect(at("-|tag:x")).toBeUndefined(); // on the negation itself
  });

  it("never returns a span outside the string, for any half-typed input", () => {
    // The same fragments the parser is swept with, at every caret each one has.
    for (const fragment of FRAGMENTS) {
      for (let caret = 0; caret <= fragment.length; caret += 1) {
        const found = completionsAt(fragment, caret);
        if (!found) continue;
        expect(found.span.start).toBeGreaterThanOrEqual(0);
        expect(found.span.end).toBeLessThanOrEqual(fragment.length);
        expect(found.span.start).toBeLessThan(found.span.end);
        // The prefix is text that is really in the query, up to the quotes the
        // tokenizer would have stripped anyway.
        expect(fragment.replace(/"/g, "")).toContain(found.prefix);
      }
    }
  });

  it("refuses a caret that is not in the string", () => {
    // What a stale caret looks like: the query moved under the field.
    expect(completionsAt("tag:x", -1)).toBeUndefined();
    expect(completionsAt("tag:x", 6)).toBeUndefined();
    expect(completionsAt("tag:x", 1.5)).toBeUndefined();
  });
});

describe("replaceSpan — accepting a completion", () => {
  /** Accept `replacement` at the caret, the way the suggestion list does. */
  function accept(marked: string, replacement: string) {
    const caret = marked.indexOf("|");
    const raw = marked.replace("|", "");
    const found = completionsAt(raw, caret);
    if (!found) throw new Error(`no completion at ${marked}`);
    return replaceSpan(raw, found.span, replacement);
  }

  it("writes a field over the word that was being typed", () => {
    expect(accept("ta|", "tag:")).toBe("tag:");
    expect(accept("chocolate ta|", "tag:")).toBe("chocolate tag:");
    expect(accept("ta|g:dessert", "tag:")).toBe("tag:dessert");
  });

  it("writes an operand without disturbing the rest of the query", () => {
    expect(accept("tag:des|", "tag:dessert")).toBe("tag:dessert");
    expect(accept("cake tag:| -tag:baked", "tag:dessert")).toBe(
      "cake tag:dessert -tag:baked",
    );
    expect(accept("(tag:des| OR tag:baked)", "tag:dessert")).toBe(
      "(tag:dessert OR tag:baked)",
    );
  });

  it("keeps a negation, because the span never covered it", () => {
    expect(accept("-tag:des|", "tag:dessert")).toBe("-tag:dessert");
    expect(accept("-ta|", "tag:")).toBe("-tag:");
  });

  it("tidies the way every other rewrite does", () => {
    // The same `tidy` pass `cycleTermAt` goes through, which is why the caller
    // clamps the caret rather than trusting `span.start + replacement.length`.
    expect(accept("cake    ta|", "tag:")).toBe("cake tag:");
  });

  it("round-trips into a query that parses to the term it names", () => {
    const next = accept("tag:cre|", 'tag:"Crème Brûlée"');
    expect(next).toBe('tag:"Crème Brûlée"');
    expect(spanless(parseQuery(next).filter)).toEqual({
      type: "text",
      field: "tag",
      value: "creme brulee",
    });
  });

  it("leaves the results standing when a bare field is accepted", () => {
    // Judgement call (a) once more: `tag:` evaluates to nothing, so the page
    // the user is looking at is the page they keep while typing the operand.
    const next = accept("chocolate ta|", "tag:");
    expect(next).toBe("chocolate tag:");
    expect(parseQuery(next).filter).toBeUndefined();
    expect(parseQuery(next).text).toBe("chocolate");
  });
});

/**
 * 32f. The ingredient completion: the caret detection it keys off, the
 * many-line matcher it checks candidates with, and the rows it offers.
 */
describe("completionsAt — inside an ingredient: value", () => {
  function at(marked: string) {
    const caret = marked.indexOf("|");
    return completionsAt(marked.replace("|", ""), caret);
  }

  it("reads the operand of ingredient:, bare, half-typed and negated", () => {
    expect(at("ingredient:|")).toEqual({
      kind: "operand",
      field: "ingredient",
      prefix: "",
      span: { start: 0, end: 11 },
    });
    expect(at("tag:dessert ingredient:cho|")).toEqual({
      kind: "operand",
      field: "ingredient",
      prefix: "cho",
      span: { start: 12, end: 26 },
    });
    expect(at("-ingredient:cho|")).toMatchObject({
      field: "ingredient",
      prefix: "cho",
      span: { start: 1, end: 15 },
    });
    expect(at('ingredient:"lime j|"')).toMatchObject({
      field: "ingredient",
      prefix: "lime j",
    });
  });

  it("is a field name, not an operand, before the colon", () => {
    expect(at("ingred|")).toMatchObject({ kind: "field", prefix: "ingred" });
  });
});

describe("anyLineMatcher — fieldMatches over many lines", () => {
  const lines = [
    "2 cups cherries, pitted",
    "1 oz fresh lime juice",
    "Crème fraîche",
    "half-and-half",
    "4 eggs",
  ];
  const matches = anyLineMatcher(lines);

  it("gives fieldMatches' answer for every needle", () => {
    const needles = [
      "cherr",
      "cherry",
      "lime juice",
      "lime  juice",
      "juice",
      "creme",
      "fraiche",
      "half-and",
      "and-half",
      "and",
      "egg",
      "eggs",
      "pitted",
      "itted",
      "",
    ];
    for (const needle of needles) {
      expect(matches(needle), needle).toBe(
        lines.some((line) => fieldMatches(line, needle)),
      );
    }
  });

  it("finds a word start anywhere, and a multi-word needle as a substring", () => {
    expect(matches("cherry")).toBe(false);
    expect(matches("cherr")).toBe(true);
    expect(matches("lime juice")).toBe(true);
    expect(matches("fresh juice")).toBe(false);
  });
});

describe("ingredientOptions — the rows an ingredient: value offers", () => {
  const lines = [
    "2 oz vodka",
    "1 oz fresh lime juice",
    "1 oz lime cordial",
    "2 cups cherries",
    "1 oz aperitif (Gnista)",
  ];
  const suggestions = {
    names: [
      "vodka",
      "lime juice",
      "lime cordial",
      "cherry",
      "gnista",
      "Gnista",
    ],
    matches: anyLineMatcher(lines),
  };
  const labels = (prefix: string) =>
    ingredientOptions(prefix, suggestions).map((option) => option.label);

  it("offers names by folded prefix, in the order given", () => {
    expect(labels("li")).toEqual(["lime juice", "lime cordial"]);
    expect(labels("LIME ")).toEqual(["lime juice", "lime cordial"]);
    expect(labels("")).toEqual([
      "vodka",
      "lime juice",
      "lime cordial",
      "gnista",
    ]);
  });

  it("drops a name the lines would not match as written", () => {
    // `cherry` is the normalized name; no line has a word starting with it.
    expect(labels("cher")).toEqual([]);
  });

  it("drops a name already typed, and folds duplicates to the first", () => {
    expect(labels("vodka")).toEqual([]);
    expect(labels("gn")).toEqual(["gnista"]);
  });

  it("writes a quoted ingredient: term that filters to those lines", () => {
    const [option] = ingredientOptions("lime j", suggestions);
    expect(option.replacement).toBe('ingredient:"lime juice"');
    const { filter } = parseQuery(option.replacement);
    expect(matchesFilter({ name: "A", ingredients: lines }, filter)).toBe(true);
    expect(
      matchesFilter({ name: "B", ingredients: ["lime cordial"] }, filter),
    ).toBe(false);
  });

  it("stops at eight rows", () => {
    const many = Array.from({ length: 20 }, (_, i) => `salt ${i}`);
    expect(
      ingredientOptions("salt", {
        names: many,
        matches: anyLineMatcher(many),
      }),
    ).toHaveLength(8);
  });
});

describe("tagCompletionOptions — aliases offer the canonical term (32i)", () => {
  const allTags = ["Christmas Cookies", "cookie cutters", "dessert"];
  const aliases = tagAliasesOf([
    {
      slug: "christmas-cookies",
      label: "Christmas Cookies",
      count: 5,
      aliases: ["biscuits", "xmas cookies"],
    },
    { slug: "dessert", label: "dessert", count: 2 },
    /* Nothing carries it: its alias offers nothing, as its label offers nothing. */
    { slug: "holiday", label: "Holiday", count: 0, aliases: ["festive"] },
  ]);

  it("lists each alias of a carried term beside its label", () => {
    expect(aliases).toEqual([
      { alias: "biscuits", label: "Christmas Cookies" },
      { alias: "xmas cookies", label: "Christmas Cookies" },
    ]);
  });

  it("an alias prefix offers the term, hinted, replacing with the term", () => {
    const [option, ...rest] = tagCompletionOptions("bisc", allTags, aliases);
    expect(rest).toEqual([]);
    expect(option).toMatchObject({
      label: "Christmas Cookies",
      hint: "also called biscuits",
      replacement: 'tag:"Christmas Cookies"',
    });
    /* Typed in full, it still offers the term: that is the point. */
    expect(
      tagCompletionOptions("biscuits", allTags, aliases).map((o) => o.label),
    ).toEqual(["Christmas Cookies"]);
    expect(tagCompletionOptions("festive", allTags, aliases)).toEqual([]);
  });

  it("never offers a term twice, and tags come first", () => {
    expect(
      tagCompletionOptions("c", allTags, aliases).map((o) => o.label),
    ).toEqual(["Christmas Cookies", "cookie cutters"]);
    expect(
      tagCompletionOptions("x", allTags, aliases).map((o) => o.label),
    ).toEqual(["Christmas Cookies"]);
    /* Without aliases, the old behaviour. */
    expect(tagCompletionOptions("bisc", allTags)).toEqual([]);
  });
});

describe("queryLanguage: tools", () => {
  const cake = { name: "Layer Cake", tools: ["mixer", "oven"] };
  const bread = { name: "Bread", tools: ["mixer?", "oven"] };
  const chili = { name: "Chili", tools: ["slow-cooker"] };
  const salad = { name: "Salad" };
  const all: FilterableRecipe[] = [cake, bread, chili, salad];
  const found = (query: string) =>
    all
      .filter((recipe) => matchesFilter(recipe, parseQuery(query).filter))
      .map(({ name }) => name);

  it("finds by tool, and by what can be made without it", () => {
    expect(found("tool:mixer")).toEqual(["Layer Cake", "Bread"]);
    expect(found("-tool:mixer")).toEqual(["Bread", "Chili", "Salad"]);
    expect(found("NOT tool:mixer")).toEqual(["Bread", "Chili", "Salad"]);
    expect(found("-tool:mixer tool:oven")).toEqual(["Bread"]);
    expect(found('tool:"slow cooker"')).toEqual(["Chili"]);
    expect(found("tool:crockpot")).toEqual(["Chili"]);
    expect(found("NOT (tool:mixer OR tool:crockpot)")).toEqual([
      "Bread",
      "Salad",
    ]);
  });

  it("reads a tool's name in plain words, and leaves the rest as text", () => {
    expect(found("slow cooker")).toEqual(["Chili"]);
    expect(found("no mixer")).toEqual(["Bread", "Chili", "Salad"]);
    expect(found("No mixer, no oven.")).toEqual(["Chili", "Salad"]);
    expect(found("no mixer or oven")).toEqual(["Chili", "Salad"]);
    expect(found("slow cooker or blender")).toEqual(["Chili"]);
    expect(found("-mixer")).toEqual(["Bread", "Chili", "Salad"]);
    expect(parseQuery("chocolate cookies with no mixer").text).toBe(
      "chocolate cookies",
    );
    expect(parseQuery("slow-cooker beef stew").text).toBe("beef stew");
    expect(parseQuery("soup in the Crock-Pot").text).toBe("soup");
    expect(parseQuery("easy slow cooker recipes").text).toBe("easy");
  });

  it("quotes, other fields and looser words stay what they were", () => {
    expect(parseQuery('"slow cooker"')).toMatchObject({
      text: "slow cooker",
      filter: undefined,
    });
    expect(parseQuery('tag:"slow cooker"').filter).toMatchObject({
      field: "tag",
    });
    expect(parseQuery("grill").text).toBe("grill");
    expect(parseQuery("oven fries").text).toBe("oven fries");
    expect(parseQuery("no sugar").text).toBe("no sugar");
    expect(parseQuery("-grill").filter).toMatchObject({
      child: { field: "any" },
    });
    expect(parseQuery("slow cooker", { plainTools: false })).toMatchObject({
      text: "slow cooker",
      filter: undefined,
    });
  });

  it("a plain term is a chip like any other", () => {
    const raw = "cookies no mixer tag:dessert";
    const [term] = filterTerms(parseQuery(raw).filter);
    expect(termText(raw, term)).toBe("no mixer");
    expect(term.negated).toBe(true);
    expect(saysNo(raw, term)).toBe(true);
    expect(removeTermAt(raw, term)).toBe("cookies tag:dessert");
    expect(cycleTermAt(raw, term)).toBe("cookies tool:mixer tag:dessert");

    const not = "NOT slow cooker";
    const [second] = filterTerms(parseQuery(not).filter);
    expect(second.negated).toBe(true);
    expect(saysNo(not, second)).toBe(false);
    const both = "slow cooker or instant pot";
    expect(cycleTermAt(both, filterTerms(parseQuery(both).filter)[0])).toBe(
      '-tool:"slow cooker or instant pot"',
    );
  });

  it("a typo's rewrite never touches the tool", () => {
    expect(rewriteFreeText("chikcen no mixer", () => "chicken")).toBe(
      "chicken no mixer",
    );
  });

  it("never throws on anything half-typed", () => {
    const whole = 'soup, no mixer or "in the slow cooker recipes) -blender';
    for (let end = 0; end <= whole.length; end += 1) {
      expect(() => parseQuery(whole.slice(0, end))).not.toThrow();
    }
  });
});

describe("groupsMatching", () => {
  const groups = [
    { name: "Slow Cooker Suppers" },
    { name: "No-Mixer Cookies" },
    { name: "Weeknight Favourites", description: "Quick, in one pan" },
  ];
  const found = (query: string) =>
    groupsMatching(groups, query).map(({ name }) => name);

  it("finds a group by its words, a tool's name among them", () => {
    expect(found("slow cooker")).toEqual(["Slow Cooker Suppers"]);
    expect(found("slow cooker supp")).toEqual(["Slow Cooker Suppers"]);
    expect(found("no mixer")).toEqual(["No-Mixer Cookies"]);
    expect(found("weeknight quick tag:dessert")).toEqual([
      "Weeknight Favourites",
    ]);
  });

  it("a typed filter selects no group", () => {
    expect(found("tag:slow")).toEqual([]);
    expect(found('tool:"slow cooker"')).toEqual([]);
    expect(found("")).toEqual([]);
  });
});
