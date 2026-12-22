// @vitest-environment node
//
// 43q: Ask — a question becomes a filled-in page. Against the real engine in
// a tmpdir (terms, recipes with lines, a meal plan), with the model's `fetch`
// stubbed — never a real model here or in CI. Pinned: which inputs read as a
// question; the answer's schema and its grounding (no invented tags, a
// holiday is a holiday, a feature or a pattern meets a line); the URLs and
// the "Opening …" labels; the prompt (the vocabulary in it, its size and
// context); the timeout and every other failure ending in the fallback word
// search; the route's auth and that nothing is written.

import { mkdtemp, readdir, rm } from "fs-extra";
import { tmpdir } from "os";
import { join } from "path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { closeCachedEnvironments } from "@discontent/cms/lmdb/environmentCache";
import { createContent } from "@discontent/cms/content/createContent";
import { recipeContentConfig } from "../websites/recipe-website/common/controller/recipeContentConfig";
import type { Recipe } from "../websites/recipe-website/common/controller/types";

import type { CurationContext } from "../websites/recipe-website/editor/controller/curation/context";
import { createGroup } from "../websites/recipe-website/editor/controller/curation/groups";
import { createRecipe } from "../websites/recipe-website/editor/controller/curation/recipes";
import { createTerm } from "../websites/recipe-website/editor/controller/curation/terms";
import {
  ASK_FALLBACK_LABEL,
  ASK_JSON_SCHEMA,
  groundAnswer,
  type AskVocabulary,
} from "../websites/recipe-website/editor/controller/ask/answer";
import {
  ask,
  ASK_TIMEOUT_MS,
  readAskVocabulary,
} from "../websites/recipe-website/editor/controller/ask/ask";
import {
  askPrompt,
  ASK_SYSTEM_PROMPT,
} from "../websites/recipe-website/editor/controller/ask/prompt";
import {
  hasNegation,
  repairOr,
  wordStem,
} from "../websites/recipe-website/editor/controller/ask/keepWords";
import {
  askOffers,
  readsLikeQuestion,
} from "../websites/recipe-website/editor/controller/ask/question";
import {
  fallbackUrl,
  isSiteUrl,
  sameOriginPath,
} from "../websites/recipe-website/editor/controller/ask/urls";
import type { LlmConfig } from "../websites/recipe-website/editor/controller/llm/client";
import {
  addTokenToUser,
  writeUser,
} from "../websites/recipe-website/editor/src/users";
import { auth } from "./stub_auth.js";

let contentDirectory: string;
let ctx: CurationContext;
let previousContentDirectory: string | undefined;

/*
 * The route's own auth, for real (27b): `requireCurationContext` reads the
 * content directory from `CONTENT_DIRECTORY` and the session from the
 * `@/auth` stub `vitest.config.js` aliases in; tokens are minted per test.
 */
const EDITOR = "admin@nextmail.com";
function signIn(on: boolean) {
  auth.mockReset();
  auth.mockResolvedValue(on ? { user: { email: EDITOR } } : null);
}
const { POST: askRoute } =
  await import("../websites/recipe-website/editor/src/app/api/ask/route");

const OLLAMA: LlmConfig = {
  url: "http://localhost:11434",
  model: "qwen3:8b",
  api: "ollama",
};

const TODAY = new Date(2026, 9, 20);

async function seed(): Promise<void> {
  for (const term of [
    { label: "Drink", slug: "drink" },
    { label: "Sour", parent: "drink" },
    { label: "Highball", parent: "drink" },
    { label: "Spirit", slug: "spirit" },
    { label: "Gin", parent: "spirit" },
    { label: "Rum", parent: "spirit" },
    { label: "Course", slug: "course" },
    { label: "Desserts", slug: "dessert", parent: "course" },
    { label: "Cookies", parent: "dessert", aliases: ["Biscuits"] },
    { label: "Salads", slug: "salad", parent: "course" },
    { label: "Holidays", slug: "holidays" },
    { label: "Christmas", parent: "holidays", aliases: ["Xmas"] },
    { label: "Halloween", parent: "holidays" },
  ]) {
    await createTerm(ctx, term);
  }
  for (const recipe of [
    {
      name: "Daiquiri",
      tags: ["drink", "sour", "rum"],
      ingredients: ["2 oz white rum", "1 oz lime juice", "3/4 oz simple syrup"],
      date: 1_000,
    },
    {
      name: "Gin and Tonic",
      tags: ["drink", "highball", "gin"],
      ingredients: ["2 oz gin", "4 oz tonic water", "1 lime wedge"],
      date: 2_000,
    },
    {
      name: "Gin Sour",
      tags: ["drink", "sour", "gin", "christmas"],
      ingredients: ["2 oz gin", "1 oz lemon juice", "1 egg white"],
      date: 3_000,
    },
    {
      name: "Black Bean Salad",
      tags: ["salad"],
      ingredients: ["1 can black beans", "1 red onion", "1/4 cup lime juice"],
      date: 4_000,
    },
    {
      name: "Egg Salad",
      tags: ["salad"],
      ingredients: ["6 eggs", "1/3 cup mayo"],
      date: 5_000,
    },
    {
      name: "Sugar Cookies",
      tags: ["cookies", "christmas"],
      ingredients: ["1 cup butter", "1 cup sugar", "3 cups flour"],
      date: 6_000,
    },
  ]) {
    await createRecipe(ctx, recipe);
  }
  await createGroup(ctx, {
    name: "Week of Oct 12",
    kind: "meal-plan",
    items: ["black-bean-salad", "egg-salad"],
  });
}

let vocabulary: AskVocabulary;

beforeEach(async () => {
  contentDirectory = await mkdtemp(join(tmpdir(), "ask-"));
  ctx = { contentDirectory };
  previousContentDirectory = process.env.CONTENT_DIRECTORY;
  process.env.CONTENT_DIRECTORY = contentDirectory;
  signIn(true);
  await seed();
  vocabulary = await readAskVocabulary(ctx);
});

afterEach(async () => {
  if (previousContentDirectory === undefined) {
    delete process.env.CONTENT_DIRECTORY;
  } else {
    process.env.CONTENT_DIRECTORY = previousContentDirectory;
  }
  vi.unstubAllGlobals();
  vi.useRealTimers();
  await closeCachedEnvironments();
  await rm(contentDirectory, { recursive: true, force: true });
});

interface Call {
  url: string;
  body: Record<string, unknown>;
}

/** A model that answers every chat with `answer` (Ollama's shape). */
function stubModel(answer: unknown) {
  const calls: Call[] = [];
  const content = typeof answer === "string" ? answer : JSON.stringify(answer);
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit) => {
      calls.push({ url, body: JSON.parse(String(init.body)) });
      return new Response(
        JSON.stringify({
          model: "qwen3:8b",
          message: { role: "assistant", content },
          done: true,
          prompt_eval_count: 900,
          eval_count: 30,
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    }),
  );
  return calls;
}

function params(url: string) {
  return new URL(url, "http://site").searchParams;
}

describe("readsLikeQuestion", () => {
  it.each([
    "what drinks can I make with lime",
    "What can I make with any kind of beans?",
    "which cookies for christmas",
    "how do I use up buttermilk",
    "should I make a punch for friday",
    "lime and gin drinks?",
    "any bean salad?",
  ])("reads %j as a question: Ask leads", (text) => {
    expect(readsLikeQuestion(text)).toBe(true);
    expect(askOffers(text)).toBe(true);
  });

  /* Dq12: a request that may as well be a search keeps Enter on the top
   * recipe; the Ask row comes after the results, unhighlighted. */
  it.each([
    "any bean salad",
    "make ahead breakfast",
    "use up buttermilk",
    "plan for thanksgiving",
    "show me something with gin",
    "I have gin and lime",
    "something sour with rum",
    "gin drinks for a party on friday night",
    "Grandma's Slow Cooker Pulled Pork with Apple Cider Barbecue Sauce",
  ])("leaves %j a search, with Ask offered after it", (text) => {
    expect(readsLikeQuestion(text)).toBe(false);
    expect(askOffers(text)).toBe(true);
  });

  it.each([
    "",
    "lime",
    "gin sour",
    "show cookies",
    "chocolate chip cookies",
    "tag:drink lime",
    "what can I make -tag:drink",
    "(gin OR rum) sour",
    "what?",
  ])("leaves %j a search, with no Ask offered", (text) => {
    expect(readsLikeQuestion(text)).toBe(false);
    expect(askOffers(text)).toBe(false);
  });
});

describe("groundAnswer", () => {
  const question = "what drinks can I make with lime";

  it("fills What can I make with a kind and a featured ingredient", () => {
    const grounded = groundAnswer(
      { page: "make", kind: "drinks", features: ["lime"] },
      vocabulary,
      question,
    );
    expect(grounded).toEqual({
      ok: true,
      target: {
        page: "make",
        url: "/make?q=tag%3Adrink+ingredient%3Alime&ask=what+drinks+can+I+make+with+lime",
        label: "What can I make: drinks with lime",
      },
    });
  });

  it("keeps pattern items as the temporary scope (`?with=`), and a plain word as a feature", () => {
    const grounded = groundAnswer(
      { page: "make", kind: "food", patterns: ["bean*"] },
      vocabulary,
      "what can I make with any beans",
    );
    expect(grounded.ok).toBe(true);
    if (!grounded.ok) return;
    const query = params(grounded.target.url);
    expect(query.get("q")).toBe("-tag:drink");
    expect(query.getAll("with")).toEqual(["bean*"]);
    expect(grounded.target.label).toBe("What can I make: dishes using bean*");

    const mayo = groundAnswer(
      { page: "make", q: "tag:salad", patterns: ["/may(o|onnaise)/"] },
      vocabulary,
      "salads with mayo",
    );
    expect(mayo.ok && params(mayo.target.url).getAll("with")).toEqual([
      "/may(o|onnaise)/",
    ]);
    expect(mayo.ok && mayo.target.label).toBe(
      "What can I make: Salads using /may(o|onnaise)/",
    );
    /* Like features, patterns are ANDed: no salad has both. */
    expect(
      groundAnswer(
        { page: "make", patterns: ["bean*", "/may(o|onnaise)/"] },
        vocabulary,
        "beans and mayo",
      ),
    ).toMatchObject({ ok: false, refusal: { code: "ungrounded" } });

    const word = groundAnswer(
      { page: "make", kind: "drinks", patterns: ["lime"] },
      vocabulary,
      question,
    );
    expect(word.ok && params(word.target.url).get("q")).toBe(
      "tag:drink ingredient:lime",
    );
  });

  it("names the tag picks in the label, and narrows by them", () => {
    const grounded = groundAnswer(
      { page: "make", kind: "drinks", q: "tag:sour", features: ["gin"] },
      vocabulary,
      "sours with gin",
    );
    expect(grounded.ok && grounded.target.label).toBe(
      "What can I make: Sour drinks with gin",
    );
  });

  it("refuses a feature no recipe in scope uses, a broken pattern, an empty scope", () => {
    expect(
      groundAnswer(
        { page: "make", kind: "drinks", features: ["quince"] },
        vocabulary,
        question,
      ),
    ).toMatchObject({ ok: false, refusal: { code: "ungrounded" } });
    /* Mayo is in a salad, never in a drink. */
    expect(
      groundAnswer(
        { page: "make", kind: "drinks", patterns: ["/mayo/"] },
        vocabulary,
        question,
      ),
    ).toMatchObject({ ok: false, refusal: { code: "ungrounded" } });
    expect(
      groundAnswer(
        { page: "make", patterns: ["/(a+)+$/"] },
        vocabulary,
        question,
      ),
    ).toMatchObject({ ok: false, refusal: { code: "invalid" } });
    expect(
      groundAnswer(
        { page: "make", kind: "drinks", q: "tag:cookies" },
        vocabulary,
        question,
      ),
    ).toMatchObject({ ok: false, refusal: { code: "ungrounded" } });
  });

  it("opens a search, with the kind written into the query", () => {
    const grounded = groundAnswer(
      { page: "search", q: "tag:sour ingredient:gin", kind: "drinks" },
      vocabulary,
      "something sour with gin",
    );
    expect(grounded).toMatchObject({
      ok: true,
      target: {
        page: "search",
        label: "Search: tag:drink tag:sour ingredient:gin",
      },
    });
    expect(grounded.ok && params(grounded.target.url).get("ask")).toBe(
      "something sour with gin",
    );
  });

  it("refuses an invented tag or group (no invented tags)", () => {
    expect(
      groundAnswer(
        { page: "search", q: "tag:tiki ingredient:rum" },
        vocabulary,
        "tiki drinks",
      ),
    ).toEqual({
      ok: false,
      refusal: { code: "ungrounded", detail: "no such tag:tiki" },
    });
    expect(
      groundAnswer({ page: "search", q: "group:brunch" }, vocabulary, "brunch"),
    ).toMatchObject({ ok: false, refusal: { code: "ungrounded" } });
    expect(
      groundAnswer({ page: "tag", slug: "tiki" }, vocabulary, "tiki"),
    ).toMatchObject({ ok: false, refusal: { code: "ungrounded" } });
  });

  it("refuses a field the query language doesn't have", () => {
    /* The real-model check (qwen3:8b): "something slow cooked with pork
       shoulder" came back as `main-ingredient:pork-shoulder`. */
    expect(
      groundAnswer(
        { page: "search", q: "main-ingredient:pork-shoulder tag:drink" },
        vocabulary,
        "pork shoulder",
      ),
    ).toEqual({
      ok: false,
      refusal: { code: "ungrounded", detail: "no such main-ingredient:" },
    });
    expect(
      groundAnswer(
        { page: "make", q: "-cuisine:mexican", kind: "drinks" },
        vocabulary,
        "not mexican",
      ),
    ).toMatchObject({ ok: false, refusal: { code: "ungrounded" } });
  });

  it("accepts a tag by any spelling and opens its canonical page", () => {
    expect(
      groundAnswer({ page: "tag", slug: "Biscuits" }, vocabulary, "biscuits"),
    ).toEqual({
      ok: true,
      target: {
        page: "tag",
        url: "/tags/cookies?ask=biscuits",
        label: "Tag: Cookies",
      },
    });
    /* A group's `group:` by name is grounded too. */
    expect(
      groundAnswer(
        { page: "search", q: 'group:"week of oct"' },
        vocabulary,
        "this week",
      ).ok,
    ).toBe(true);
  });

  it("opens a holiday, by alias too, with its kind; never a non-holiday", () => {
    expect(
      groundAnswer(
        { page: "holiday", slug: "xmas", kind: "drinks" },
        vocabulary,
        "christmas cocktails",
      ),
    ).toEqual({
      ok: true,
      target: {
        page: "holiday",
        url: "/holidays/christmas?kind=drinks&ask=christmas+cocktails",
        label: "Christmas: drinks",
      },
    });
    expect(
      groundAnswer(
        { page: "holiday", slug: "halloween", kind: "any" },
        vocabulary,
        "halloween",
      ),
    ).toMatchObject({
      ok: true,
      target: { url: "/holidays/halloween?ask=halloween", label: "Halloween" },
    });
    expect(
      groundAnswer({ page: "holiday", slug: "sour" }, vocabulary, "sour"),
    ).toMatchObject({ ok: false, refusal: { code: "ungrounded" } });
  });

  it("opens a plan by its slug; an unknown one is refused", () => {
    expect(
      groundAnswer(
        { page: "plan", slug: "week-of-oct-12" },
        vocabulary,
        "this week's plan",
      ),
    ).toEqual({
      ok: true,
      target: {
        page: "plan",
        url: "/group/week-of-oct-12?ask=this+week%27s+plan",
        label: "Meal plan: Week of Oct 12",
      },
    });
    expect(
      groundAnswer({ page: "plan", slug: "next-week" }, vocabulary, "plan"),
    ).toMatchObject({ ok: false, refusal: { code: "ungrounded" } });
  });

  it("refuses what isn't an answer", () => {
    for (const data of [
      null,
      "make",
      { page: "recipe", slug: "daiquiri" },
      { page: "make", features: "lime" },
      { page: "search" },
      { page: "make", features: ["a", "b", "c", "d", "e"] },
    ]) {
      const grounded = groundAnswer(data, vocabulary, "q");
      expect(grounded.ok).toBe(false);
    }
  });

  it("drops fields a page doesn't read and empty strings", () => {
    expect(
      groundAnswer(
        { page: "tag", slug: "gin", q: "", features: [], reason: "it's gin" },
        vocabulary,
        "gin",
      ),
    ).toMatchObject({ ok: true, target: { url: "/tags/gin?ask=gin" } });
  });
});

/*
 * 62c: Ask keeps its words. The real-model check (qwen) answered "christmas
 * cookies with molasses" with `/tags/christmas` — grounded, the cookies and
 * the molasses gone. The backstop puts dropped words back: a narrower tag
 * the words name (Dc1), a word that names a term as `tag:` and the rest as
 * free text (Dc2), never a word that would empty the page (Dc3), and nothing
 * when the question negates (Dc4). A bare word beside an OR is made a tag or
 * dropped (Dc5).
 */
describe("groundAnswer keeps the question's words (62c)", () => {
  /** Re-read after a test's own terms and recipes. */
  async function reread() {
    vocabulary = await readAskVocabulary(ctx);
  }

  it.each(["christmas", "cookies"])(
    "turns a tag page that dropped words into a search on the narrower tag the words name (Christmas Cookies under %s, Dc1)",
    async (parent) => {
      await createTerm(ctx, { label: "Christmas Cookies", parent });
      await createRecipe(ctx, {
        name: "Gingerbread Cookies",
        tags: ["christmas-cookies"],
        ingredients: ["1/2 cup molasses", "3 cups flour"],
        date: 7_000,
      });
      await reread();
      const question = "christmas cookies with molasses";
      expect(
        groundAnswer({ page: "tag", slug: "christmas" }, vocabulary, question),
      ).toEqual({
        ok: true,
        target: {
          page: "search",
          url: "/search?q=tag%3Achristmas-cookies+molasses&ask=christmas+cookies+with+molasses",
          label: "Search: tag:christmas-cookies molasses",
        },
      });
      /* The words name only the narrower tag: its own page, not a search. */
      expect(
        groundAnswer(
          { page: "tag", slug: "christmas" },
          vocabulary,
          "christmas cookies",
        ),
      ).toEqual({
        ok: true,
        target: {
          page: "tag",
          url: "/tags/christmas-cookies?ask=christmas+cookies",
          label: "Tag: Christmas Cookies",
        },
      });
    },
  );

  it("without a narrower tag, a word that names a term is a tag and the rest free text (Dc2)", async () => {
    await createRecipe(ctx, {
      name: "Molasses Crinkles",
      tags: ["cookies", "christmas"],
      ingredients: ["1/4 cup molasses", "2 cups flour"],
      date: 7_000,
    });
    await reread();
    const grounded = groundAnswer(
      { page: "tag", slug: "christmas" },
      vocabulary,
      "christmas cookies with molasses",
    );
    expect(grounded.ok && grounded.target.page).toBe("search");
    expect(grounded.ok && params(grounded.target.url).get("q")).toBe(
      "tag:christmas tag:cookies molasses",
    );
  });

  it("leaves out, and names, a word that would empty the page (Dc3)", () => {
    /* No Christmas cookie has saffron; the cookies are still put back. */
    expect(
      groundAnswer(
        { page: "tag", slug: "christmas" },
        vocabulary,
        "christmas cookies with saffron",
      ),
    ).toMatchObject({
      ok: true,
      target: {
        page: "search",
        url: "/search?q=tag%3Achristmas+tag%3Acookies&ask=christmas+cookies+with+saffron",
        label: "Search: tag:christmas tag:cookies (no match for saffron)",
      },
    });
    /* A tag page whose only extra word finds nothing stays the tag page. */
    expect(
      groundAnswer(
        { page: "tag", slug: "cookies" },
        vocabulary,
        "saffron cookies",
      ),
    ).toMatchObject({
      ok: true,
      target: {
        page: "tag",
        url: "/tags/cookies?ask=saffron+cookies",
        label: "Tag: Cookies (no match for saffron)",
      },
    });
  });

  it.each([
    ["christmas", "christmas", "/tags/christmas?ask=christmas"],
    ["xmas", "Xmas", "/tags/christmas?ask=Xmas"],
    ["cookies", "show me the cookies", "/tags/cookies?ask=show+me+the+cookies"],
    ["cookies", "Biscuits?", "/tags/cookies?ask=Biscuits%3F"],
    [
      "cookies",
      "what are some good cookie recipes",
      "/tags/cookies?ask=what+are+some+good+cookie+recipes",
    ],
    ["salad", "Salads", "/tags/salad?ask=Salads"],
    ["dessert", "dessert cookies", "/tags/cookies?ask=dessert+cookies"],
  ])(
    "keeps a question that only names tags a tag page (answer %s; stopwords, plurals, aliases): %j",
    (slug, question, url) => {
      expect(
        groundAnswer({ page: "tag", slug }, vocabulary, question),
      ).toMatchObject({ ok: true, target: { page: "tag", url } });
    },
  );

  it('reads a plural as its term: "gin sours" on the Sour page is tag:sour tag:gin', () => {
    expect(
      groundAnswer({ page: "tag", slug: "sour" }, vocabulary, "gin sours"),
    ).toMatchObject({
      ok: true,
      target: { page: "search", label: "Search: tag:sour tag:gin" },
    });
  });

  it("leaves an answer that keeps its words untouched", () => {
    for (const [answer, question, label] of [
      [
        { page: "search", q: "tag:sour ingredient:gin" },
        "something sour with gin",
        "Search: tag:sour ingredient:gin",
      ],
      /* Claude's answer in the 62 real check: `ingredient:` keeps a word. */
      [
        { page: "search", q: "tag:cookies ingredient:sugar" },
        "sugar cookies",
        "Search: tag:cookies ingredient:sugar",
      ],
      [
        { page: "search", q: "tag:christmas tag:cookies ingredient:butter" },
        "christmas cookies with butter",
        "Search: tag:christmas tag:cookies ingredient:butter",
      ],
      /* Dc6: context words no term or ingredient places stay out of a
         search answer, unnamed (Claude's "something quick with chickpeas
         for a weeknight dinner" → `ingredient:chickpeas tag:quick
         -tag:drink`, unchanged). */
      [
        { page: "search", q: "tag:salad ingredient:lime" },
        "something with lime for a weeknight dinner salad",
        "Search: tag:salad ingredient:lime",
      ],
    ] as const) {
      expect(groundAnswer(answer, vocabulary, question)).toMatchObject({
        ok: true,
        target: { page: "search", label },
      });
    }
    /* What can I make and the other pages are as the model answered. */
    expect(
      groundAnswer(
        { page: "make", kind: "drinks", features: ["lime"] },
        vocabulary,
        "what drinks can I make with lime and mint",
      ),
    ).toMatchObject({
      ok: true,
      target: { label: "What can I make: drinks with lime" },
    });
  });

  it("puts back into a search answer only terms and known ingredients, and never names a word left out (Dc6)", () => {
    /* "christmas" names a term, "butter" is in a line. */
    expect(
      groundAnswer(
        { page: "search", q: "tag:cookies" },
        vocabulary,
        "christmas cookies with butter",
      ),
    ).toMatchObject({
      ok: true,
      target: {
        page: "search",
        label: "Search: tag:cookies tag:christmas ingredient:butter",
      },
    });
    /* An ingredient no cookie has would empty the page: left out, unnamed. */
    expect(
      groundAnswer(
        { page: "search", q: "tag:cookies" },
        vocabulary,
        "cookies with lime",
      ),
    ).toMatchObject({
      ok: true,
      target: { page: "search", label: "Search: tag:cookies" },
    });
    /* A plural finds its line's singular: "limes" is `ingredient:lime`. */
    expect(
      groundAnswer(
        { page: "search", q: "tag:drink" },
        vocabulary,
        "drinks with limes",
      ),
    ).toMatchObject({
      ok: true,
      target: { page: "search", label: "Search: tag:drink ingredient:lime" },
    });
  });

  it("still checks what it adds when the answer's own free words don't all meet one recipe (62c review)", () => {
    /* "smoky lime" meets no recipe with both words, so each addition is
       checked as the search reads free words: any one of them. tag:gin
       keeps the Gin and Tonic (its lime wedge); tag:cookies would leave
       nothing, so it stays out. */
    expect(
      groundAnswer(
        { page: "search", q: "smoky lime" },
        vocabulary,
        "smoky lime gin cookies",
      ),
    ).toMatchObject({
      ok: true,
      target: { page: "search", label: "Search: smoky lime tag:gin" },
    });
    /* An answer that finds nothing either way gains nothing. */
    expect(
      groundAnswer(
        { page: "search", q: "smoky ingredient:rum" },
        vocabulary,
        "smoky rum cocktail with lime",
      ),
    ).toMatchObject({
      ok: true,
      target: { page: "search", label: "Search: smoky ingredient:rum" },
    });
  });

  it("prefers a narrower term with a record, which opens /search on its card (62c review, Dc1)", async () => {
    await createTerm(ctx, { label: "Christmas Cookies", parent: "christmas" });
    /*
     * Written straight through the engine, as content from before slug
     * refs is: a seat's write would give the carried-only tag a record.
     */
    await createContent({
      config: recipeContentConfig,
      slug: "gingerbread-cookies",
      data: {
        name: "Gingerbread Cookies",
        /* A carried-only tag that places more of the words. */
        tags: ["christmas-cookies", "christmas-molasses-cookies"],
        ingredients: [
          { ingredient: "1/2 cup molasses" },
          { ingredient: "3 cups flour" },
        ],
        date: 7_000,
      } as Recipe,
      contentDirectory: ctx.contentDirectory,
    });
    await reread();
    expect(
      groundAnswer(
        { page: "tag", slug: "christmas" },
        vocabulary,
        "christmas molasses cookies",
      ),
    ).toMatchObject({
      ok: true,
      target: {
        page: "search",
        label: "Search: tag:christmas-cookies molasses",
      },
    });
  });

  it("tries at most ASK_KEEP_WORDS dropped words", () => {
    expect(
      groundAnswer(
        { page: "tag", slug: "cookies" },
        vocabulary,
        "cookies alpha bravo charlie delta echo foxtrot golf hotel india juliet",
      ),
    ).toMatchObject({
      ok: true,
      target: {
        page: "tag",
        label:
          "Tag: Cookies (no match for alpha, bravo, charlie, delta, echo, foxtrot, golf and hotel)",
      },
    });
  });

  it("reads no-bake and free-range as compounds, not negations (62c review)", async () => {
    expect(hasNegation("no-bake cookies")).toBe(false);
    expect(hasNegation("free-range egg salad")).toBe(false);
    expect(hasNegation("gluten-free cookies")).toBe(true);
    expect(hasNegation("sugar free cookies")).toBe(true);
    expect(
      groundAnswer(
        { page: "tag", slug: "salad" },
        vocabulary,
        "free-range egg salad",
      ),
    ).toMatchObject({
      ok: true,
      target: {
        page: "search",
        label: "Search: tag:salad egg (no match for range)",
      },
    });
    await createRecipe(ctx, {
      name: "No-Bake Cookies",
      tags: ["cookies"],
      ingredients: ["2 cups oats"],
      date: 7_000,
    });
    await reread();
    expect(
      groundAnswer(
        { page: "tag", slug: "cookies" },
        vocabulary,
        "no-bake cookies",
      ),
    ).toMatchObject({
      ok: true,
      target: { page: "search", label: "Search: tag:cookies bake" },
    });
  });

  it("leaves a question with a negation as the model answered it (Dc4)", () => {
    for (const question of [
      "cookies without butter",
      "cookies with no butter",
      "gluten-free cookies",
    ]) {
      expect(
        groundAnswer({ page: "tag", slug: "cookies" }, vocabulary, question),
      ).toMatchObject({
        ok: true,
        target: { page: "tag", label: "Tag: Cookies" },
      });
    }
  });

  it("makes a bare word in an OR a tag, and drops a recipe slug with its OR (Dc5)", () => {
    /* The 62 real check on Claude: "a smoky mezcal cocktail" came back as
       `mezcal-margarita OR ingredient:mezcal` — a free word is required, so
       that OR meant "mezcal-margarita AND ingredient:mezcal". The words
       backstop then adds the drink root and a known ingredient; "smoky"
       is neither, and stays out unnamed (Dc6). */
    expect(
      groundAnswer(
        { page: "search", q: "daiquiri OR ingredient:rum" },
        vocabulary,
        "a smoky lime rum cocktail",
      ),
    ).toMatchObject({
      ok: true,
      target: {
        page: "search",
        label: "Search: ingredient:rum tag:drink ingredient:lime",
      },
    });
    expect(
      groundAnswer(
        { page: "search", q: "(gin OR rum)" },
        vocabulary,
        "gin or rum sours",
      ),
    ).toMatchObject({
      ok: true,
      target: {
        page: "search",
        label: "Search: (tag:gin OR tag:rum) tag:sour",
      },
    });
    expect(repairOr("(daiquiri OR tag:gin) OR rum", vocabulary)).toEqual({
      q: "(tag:gin) OR tag:rum",
      changes: ["daiquiri (a recipe) dropped", "rum → tag:rum"],
    });
    /* No OR, or a word that is neither: as written. */
    expect(repairOr("daiquiri", vocabulary).q).toBe("daiquiri");
    expect(repairOr("tag:sour OR lime", vocabulary).q).toBe("tag:sour OR lime");
  });

  it("reads plurals by stem", () => {
    for (const [a, b] of [
      ["cookies", "cookie"],
      ["sours", "sour"],
      ["dishes", "dish"],
      ["tomatoes", "tomato"],
      ["berries", "berry"],
      ["molasses", "molasses"],
      ["glasses", "glass"],
    ]) {
      expect(wordStem(a)).toBe(wordStem(b));
    }
    expect(wordStem("hummus")).toBe("hummus");
  });

  it("reads an empty corpus without creating an index (F30), and grounds on it", async () => {
    const empty = await mkdtemp(join(tmpdir(), "ask-empty-"));
    try {
      const bare = await readAskVocabulary({ contentDirectory: empty });
      expect(await readdir(empty)).toEqual([]);
      expect(bare.recipes).toEqual([]);
      expect(
        groundAnswer({ page: "tag", slug: "christmas" }, bare, "christmas"),
      ).toMatchObject({ ok: false, refusal: { code: "ungrounded" } });
      expect(
        groundAnswer(
          { page: "search", q: "cookies" },
          bare,
          "christmas cookies with molasses",
        ),
      ).toMatchObject({
        ok: true,
        /* No term or ingredient to put back: the answer as given. */
        target: { label: "Search: cookies" },
      });
    } finally {
      await rm(empty, { recursive: true, force: true });
    }
  });
});

describe("askPrompt", () => {
  it("keeps the question's words: free text, never an OR of free words (62c)", () => {
    expect(ASK_SYSTEM_PROMPT).toContain("Keep every word of the question");
    expect(ASK_SYSTEM_PROMPT).toContain(
      'Q: christmas cookies with molasses\nA: {"page":"search","q":"tag:christmas-cookies molasses"}',
    );
    expect(ASK_SYSTEM_PROMPT).toContain(
      "never put a free word or a recipe's slug in an OR",
    );
  });

  it("carries the query language, the pages, the vocabulary and the plans", () => {
    const prompt = askPrompt("christmas cocktails", vocabulary, TODAY);
    expect(prompt.system).toBe(ASK_SYSTEM_PROMPT);
    for (const word of ["tag:", "ingredient:", "group:", "-tag:"]) {
      expect(prompt.system).toContain(word);
    }
    for (const page of ['"make"', '"search"', '"holiday"', '"tag"', '"plan"']) {
      expect(prompt.system).toContain(page);
    }
    expect(prompt.user).toContain("Today is 2026-10-20.");
    expect(prompt.user).toMatch(
      /^Food, Course \(tag:course\): .*dessert=Desserts \[cookies \(also biscuits\)\]/m,
    );
    expect(prompt.user).toMatch(
      /^Food, Holidays \(tag:holidays\): .*christmas \(also xmas\)/m,
    );
    expect(prompt.user).toMatch(/^Drinks, Spirit \(tag:spirit\): gin, rum$/m);
    expect(prompt.user).toContain("week-of-oct-12=Week of Oct 12 (meal plan,");
    expect(prompt.user.endsWith("QUESTION: christmas cocktails")).toBe(true);
  });

  it("is sized to fit the smallest context (40a)", () => {
    const prompt = askPrompt("what drinks can I make with lime", vocabulary);
    expect(prompt.tokens).toBeGreaterThan(500);
    expect(prompt.tokens).toBeLessThan(2_500);
    expect(prompt.numCtx).toBe(4_096);
  });
});

describe("ask", () => {
  it("asks the model once, schema-constrained and sized, and opens the grounded page", async () => {
    const calls = stubModel({
      page: "make",
      kind: "drinks",
      features: ["lime"],
    });
    const result = await ask(ctx, "  what drinks can I make\nwith lime ", {
      config: OLLAMA,
      vocabulary,
    });
    expect(result).toMatchObject({
      question: "what drinks can I make with lime",
      page: "make",
      url: "/make?q=tag%3Adrink+ingredient%3Alime&ask=what+drinks+can+I+make+with+lime",
      label: "What can I make: drinks with lime",
      model: expect.stringMatching(/^the local model/),
      numCtx: 4_096,
    });
    expect(result.fallback).toBeUndefined();
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe("http://localhost:11434/api/chat");
    expect(calls[0].body.format).toEqual(ASK_JSON_SCHEMA);
    expect(calls[0].body.options).toEqual({ num_ctx: 4_096, temperature: 0 });
    const messages = calls[0].body.messages as { content: string }[];
    expect(messages[1].content).toContain(
      "QUESTION: what drinks can I make with lime",
    );
  });

  it("falls back to the word search when the model invents a tag", async () => {
    stubModel({ page: "search", q: "tag:tiki" });
    const result = await ask(ctx, "tiki drinks?", {
      config: OLLAMA,
      vocabulary,
    });
    expect(result).toMatchObject({
      page: "search",
      url: "/search?q=tiki+drinks%3F&ask=tiki+drinks%3F",
      label: ASK_FALLBACK_LABEL,
      fallback: { code: "ungrounded", detail: "no such tag:tiki" },
    });
  });

  it("falls back on an answer that is not JSON, and on a server error", async () => {
    stubModel("make, probably");
    expect(
      (await ask(ctx, "anything", { config: OLLAMA, vocabulary })).fallback,
    ).toMatchObject({ code: "model" });

    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("boom", { status: 502 })),
    );
    expect(
      (await ask(ctx, "anything", { config: OLLAMA, vocabulary })).fallback,
    ).toMatchObject({ code: "model" });
  });

  it("falls back when the model doesn't answer in time", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(
        (_url: string, init: RequestInit) =>
          new Promise((_resolve, reject) => {
            init.signal?.addEventListener("abort", () =>
              reject(init.signal?.reason),
            );
          }),
      ),
    );
    const result = await ask(ctx, "what can I make", {
      config: OLLAMA,
      vocabulary,
      timeoutMs: 40,
    });
    expect(result).toMatchObject({
      url: "/search?q=what+can+I+make&ask=what+can+I+make",
      label: ASK_FALLBACK_LABEL,
      fallback: { code: "timeout", detail: "no answer within 0 s" },
    });
    expect(ASK_TIMEOUT_MS).toBe(30_000);

    /* The `gpu` line was let go: the next Ask gets it and its answer. */
    stubModel({ page: "make", kind: "drinks", features: ["lime"] });
    const next = await ask(ctx, "what drinks can I make with lime", {
      config: OLLAMA,
      vocabulary,
      timeoutMs: 5_000,
    });
    expect(next.fallback).toBeUndefined();
    expect(next.label).toBe("What can I make: drinks with lime");
  });

  it("stops when the caller goes away, and lets the line go", async () => {
    const seen: AbortSignal[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(
        (_url: string, init: RequestInit) =>
          new Promise((_resolve, reject) => {
            if (init.signal) seen.push(init.signal);
            init.signal?.addEventListener("abort", () =>
              reject(init.signal?.reason),
            );
          }),
      ),
    );
    const caller = new AbortController();
    const asking = ask(ctx, "what can I make", {
      config: OLLAMA,
      vocabulary,
      signal: caller.signal,
    });
    await vi.waitFor(() => expect(seen).not.toHaveLength(0));
    const started = Date.now();
    caller.abort();
    const result = await asking;
    /* Not the 30 s budget: the call ended with the caller. */
    expect(Date.now() - started).toBeLessThan(5_000);
    expect(seen.every((signal) => signal.aborted)).toBe(true);
    expect(result.fallback?.code).toBe("model");
    expect(result.url).toBe(fallbackUrl("what can I make"));

    stubModel({ page: "make", kind: "drinks", features: ["lime"] });
    const next = await ask(ctx, "what drinks can I make with lime", {
      config: OLLAMA,
      vocabulary,
      timeoutMs: 5_000,
    });
    expect(next.fallback).toBeUndefined();
  });

  it("falls back without a call when no model is set up", async () => {
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    const saved = {
      url: process.env.RECIPE_LLM_URL,
      api: process.env.RECIPE_LLM_API,
    };
    delete process.env.RECIPE_LLM_URL;
    delete process.env.RECIPE_LLM_API;
    try {
      const result = await ask(ctx, "what can I make with lime", {
        vocabulary,
      });
      expect(result.fallback).toEqual({
        code: "unconfigured",
        detail: "no model is set up",
      });
      expect(result.url).toBe(fallbackUrl("what can I make with lime"));
      expect(fetch).not.toHaveBeenCalled();
    } finally {
      if (saved.url !== undefined) process.env.RECIPE_LLM_URL = saved.url;
      if (saved.api !== undefined) process.env.RECIPE_LLM_API = saved.api;
    }
  });
});

describe("POST /api/ask", () => {
  function post(
    body: unknown,
    { token, signal }: { token?: string; signal?: AbortSignal } = {},
  ) {
    return askRoute(
      new Request("http://editor/api/ask", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          ...(token ? { authorization: `Bearer ${token}` } : {}),
        },
        body: typeof body === "string" ? body : JSON.stringify(body),
        signal,
      }),
    );
  }

  /** The editor's model, for the route (it reads `llmConfig()`). */
  async function withModel<T>(run: () => Promise<T>): Promise<T> {
    const previous = process.env.RECIPE_LLM_URL;
    process.env.RECIPE_LLM_URL = "http://127.0.0.1:11434";
    try {
      return await run();
    } finally {
      if (previous === undefined) delete process.env.RECIPE_LLM_URL;
      else process.env.RECIPE_LLM_URL = previous;
    }
  }

  async function mint(scope: "read" | "write"): Promise<string> {
    await writeUser(contentDirectory, { email: EDITOR, password: "hashed" });
    return addTokenToUser(contentDirectory, EDITOR, `ask-${scope}`, { scope });
  }

  it("answers a guest 401, and a bad body 400", async () => {
    signIn(false);
    expect((await post({ question: "gin?" })).status).toBe(401);
    expect(
      (await post({ question: "gin?" }, { token: "rcp_deadbeef_nope" })).status,
    ).toBe(401);
    signIn(true);
    expect((await post({})).status).toBe(400);
    expect((await post({ question: "x".repeat(301) })).status).toBe(400);
    expect((await post({ question: "gin", extra: 1 })).status).toBe(400);
  });

  /* 27b: Ask is a read, as the git reads and `/api/jobs` are — a read token
   * may ask, and a write token, which can do everything a read token can,
   * may too (only a write route answers a read token 403). */
  it.each(["read", "write"] as const)(
    "takes a %s-scope token with no session",
    async (scope) => {
      const token = await mint(scope);
      signIn(false);
      stubModel({ page: "search", q: "tag:sour" });
      const response = await withModel(() =>
        post({ question: "something sour" }, { token }),
      );
      expect(response.status).toBe(200);
      expect(await response.json()).toMatchObject({
        page: "search",
        url: "/search?q=tag%3Asour&ask=something+sour",
      });
    },
  );

  it("stops the model when the request is dropped", async () => {
    const seen: AbortSignal[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(
        (_url: string, init: RequestInit) =>
          new Promise((_resolve, reject) => {
            if (init.signal) seen.push(init.signal);
            init.signal?.addEventListener("abort", () =>
              reject(init.signal?.reason),
            );
          }),
      ),
    );
    const request = new AbortController();
    const started = Date.now();
    const answering = withModel(async () => {
      const response = post(
        { question: "what can I make" },
        { signal: request.signal },
      );
      await vi.waitFor(() => expect(seen).not.toHaveLength(0));
      request.abort();
      return response;
    });
    const response = await answering;
    expect(seen.every((signal) => signal.aborted)).toBe(true);
    /* 61b review (Db6): Auto's `/api/ps` read stops with the request too,
     * not at its own 2 s bound. */
    expect(Date.now() - started).toBeLessThan(1_500);
    /* Nobody reads it; still the fallback, never a 500. */
    expect(response.status).toBe(200);
    expect((await response.json()).fallback).toMatchObject({ code: "model" });
  });

  /* 61b review (Db10): spending the Claude API needs a write token, as
   * `/grams` and `/nutrition` have it. */
  it("a read token may not spend the Claude API: `model: claude` is 403, and its Auto never routes to Claude", async () => {
    const token = await mint("read");
    signIn(false);
    /* No local model and a Claude key: Auto would be Claude. */
    vi.stubEnv("RECIPE_LLM_URL", "");
    vi.stubEnv("RECIPE_LLM_API", "");
    vi.stubEnv("RECIPE_LLM_CLAUDE_API_KEY", "sk-ant-test");
    /* Settings' default: none saved (Auto). */
    vi.stubEnv("SETTINGS_DIRECTORY", join(contentDirectory, "no-settings"));
    try {
      const calls = stubModel({ page: "search", q: "tag:sour" });
      const refused = await post(
        { question: "something sour", model: "claude" },
        { token },
      );
      expect(refused.status).toBe(403);
      expect((await refused.json()).error.code).toBe("forbidden");
      const auto = await post({ question: "something sour" }, { token });
      expect(auto.status).toBe(200);
      const body = await auto.json();
      expect(body.fallback).toMatchObject({ code: "unconfigured" });
      expect(body.modelUsed).toMatchObject({
        use: "none",
        reason:
          "no local model here, and a read-only API token can't spend the Claude API",
      });
      expect(calls).toEqual([]);
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("reads the site, asks the model, writes nothing", async () => {
    const before = await readdir(contentDirectory, { recursive: true });
    const previous = process.env.RECIPE_LLM_URL;
    process.env.RECIPE_LLM_URL = "http://127.0.0.1:11434";
    try {
      stubModel({ page: "holiday", slug: "christmas", kind: "drinks" });
      const response = await post({ question: "christmas cocktails" });
      expect(response.status).toBe(200);
      const body = await response.json();
      expect(body).toMatchObject({
        page: "holiday",
        url: "/holidays/christmas?kind=drinks&ask=christmas+cocktails",
        label: "Christmas: drinks",
      });
      expect(isSiteUrl(body.url)).toBe(true);
    } finally {
      if (previous === undefined) delete process.env.RECIPE_LLM_URL;
      else process.env.RECIPE_LLM_URL = previous;
    }
    const after = await readdir(contentDirectory, { recursive: true });
    expect(after.sort()).toEqual(before.sort());
  });
});

describe("sameOriginPath", () => {
  it("keeps a path on this site, and refuses one that would leave", () => {
    const origin = "http://editor.example:3000";
    expect(sameOriginPath("/make?q=tag%3Adrink#top", origin)).toBe(
      "/make?q=tag%3Adrink#top",
    );
    /* What the parser makes of a tab: another host, refused either way. */
    expect(new URL("/\t/evil.example", origin).host).toBe("evil.example");
    for (const url of ["/\t/evil.example", "//evil.example", "https://x.y/"]) {
      expect(sameOriginPath(url, origin)).toBeUndefined();
    }
  });
});

describe("isSiteUrl", () => {
  it("takes a site path and nothing else", () => {
    expect(isSiteUrl("/make?q=")).toBe(true);
    for (const url of [
      "//evil.example",
      "/\\evil",
      "/\t/evil.example",
      "/\n/evil.example",
      "/\r\n/evil.example",
      "https://x.y/",
      "make",
      3,
    ]) {
      expect(isSiteUrl(url)).toBe(false);
    }
  });
});
