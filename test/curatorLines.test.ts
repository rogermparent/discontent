// @vitest-environment node
//
// 57a: one ask per line (Roger's 56 b01, and the convention agreed in chat
// on 2026-12-02). An ask of two or more non-empty lines is split by its
// lines, always: each line is its own part (list markers stripped), read by
// the same rules 56b reads a part by; a line that itself leads with a
// removal and goes on is split further; one line the rules can't read holds
// nothing and the answer names it. A single line runs exactly as before.
// End to end through `runAgentJob` on a stand-in model (never a real one,
// D5); case u's scorer is checked on the same run.

import { mkdtemp, rm } from "fs-extra";
import { tmpdir } from "os";
import { join } from "path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { closeCachedEnvironments } from "@discontent/cms/lmdb/environmentCache";

import { agentAsk } from "../websites/recipe-website/editor/cli/commands/agent";
import {
  runAgentJob,
  type AgentJobResult,
  type AgentJobSpec,
} from "../websites/recipe-website/editor/controller/agent/job";
import {
  guessAsk,
  intentAtStart,
  type AgentIntentChoice,
} from "../websites/recipe-website/editor/controller/agent/intents/guess";
import { settleIntent } from "../websites/recipe-website/editor/controller/agent/intents/classify";
import {
  ASK_LINES_MAX,
  askLines,
  quoteLine,
} from "../websites/recipe-website/editor/controller/agent/intents/lines";
import {
  linesAnswer,
  splitAsk,
  type PartsOutcome,
} from "../websites/recipe-website/editor/controller/agent/intents/compound";
import {
  historyOf,
  readTranscriptText,
  transcriptRecords,
  type TranscriptRecord,
} from "../websites/recipe-website/editor/controller/agent/transcript";
import { heldCalls } from "../websites/recipe-website/editor/controller/agent/held";
import type { CurationContext } from "../websites/recipe-website/editor/controller/curation/context";
import { createRecipe } from "../websites/recipe-website/editor/controller/curation/recipes";
import { createTerm } from "../websites/recipe-website/editor/controller/curation/terms";
import {
  createGroup,
  getGroup,
  listGroups,
} from "../websites/recipe-website/editor/controller/curation/groups";
import { addToShopping } from "../websites/recipe-website/editor/controller/curation/shopping";
import {
  jobLabel,
  jobResources,
  jobTier,
} from "../websites/recipe-website/editor/controller/jobs/kinds";
import { NO_JOB } from "../websites/recipe-website/editor/controller/jobs/context";
import { runJob } from "../websites/recipe-website/editor/controller/jobs/run";
import type {
  ChatJsonRequest,
  ChatJsonResult,
} from "../websites/recipe-website/editor/controller/llm/client";
import { setFetchGuardTesting } from "../websites/recipe-website/editor/controller/urlGuard";
import {
  callRecords,
  checkHeldChange,
  checkParts,
  parseCases,
  type CasePart,
} from "../websites/recipe-website/editor/scripts/agentMeasure";
import caseFile from "../websites/recipe-website/editor/scripts/curator-cases.json";

const MODEL_URL = "http://model.test:11434";

/* ------------------------------------------------------------------ */
/* The lines, read in code                                             */
/* ------------------------------------------------------------------ */

const partsOf = (ask: string) => {
  const split = splitAsk(ask);
  return split && "parts" in split
    ? split.parts.map((part) => [part.line, part.text, part.intent])
    : split;
};

const unreadOf = (ask: string) => {
  const split = splitAsk(ask);
  return split && "lineUnread" in split ? split.lineUnread : split;
};

describe("one ask per line, read in code (57a)", () => {
  it("takes each non-empty line, its list marker gone", () => {
    expect(
      askLines(
        "1. take the turkey off the Thanksgiving plan\n2) give me a plan for 8\r\n\n  - I bought eggs  \n* feature the Christmas cookies\n• find me 3 new turkey recipes online\n-\n",
      ),
    ).toEqual([
      "take the turkey off the Thanksgiving plan",
      "give me a plan for 8",
      "I bought eggs",
      "feature the Christmas cookies",
      "find me 3 new turkey recipes online",
    ]);
    expect(askLines("I bought eggs")).toEqual(["I bought eggs"]);
    expect(askLines("\n\n  I bought eggs\n\n")).toEqual(["I bought eggs"]);
    expect(askLines("   \n ")).toEqual([]);
    /* A number that is no marker stays: "2 cups" isn't "2.". */
    expect(askLines("2 cups of flour\nI bought eggs")[0]).toBe(
      "2 cups of flour",
    );
    expect(quoteLine("a".repeat(100))).toHaveLength(80);
    expect(quoteLine("  put   them\ton the list ")).toBe(
      "put them on the list",
    );
  });

  it("splits an ask of several lines into one part per line, each its own intent", () => {
    expect(
      partsOf(
        "take the cranberry curd tart off the Thanksgiving plan\nput the pernil on the shopping list\nI bought eggs",
      ),
    ).toEqual([
      [1, "take the cranberry curd tart off the Thanksgiving plan", "plan"],
      [2, "put the pernil on the shopping list", "shopping"],
      [3, "I bought eggs", "pantry"],
    ]);
    const split = splitAsk(
      "1. take the turkey off the Thanksgiving plan\n2. give me a plan for 8\n\n3. feature the Christmas cookies\n4. find me 3 new turkey recipes online",
    );
    expect(split && "parts" in split ? split.lines : undefined).toBe(4);
    expect(
      split && "parts" in split
        ? split.parts.map((part) => [
            part.line,
            part.intent,
            part.removal?.dish,
          ])
        : split,
    ).toEqual([
      [1, "plan", "turkey"],
      [2, "plan", undefined],
      [3, "homepage", undefined],
      [4, "online", undefined],
    ]);
  });

  it("needs no ask's word to lead a line of its own", () => {
    /* "the pernil on the shopping list" leads with no ask's word: as a
     * clause after "and" it would be unread (56b's ASK_LEAD), as a line
     * it is the person's own ask. */
    expect(partsOf("the pernil on the shopping list\nI'm out of eggs")).toEqual(
      [
        [1, "the pernil on the shopping list", "shopping"],
        [2, "I'm out of eggs", "pantry"],
      ],
    );
  });

  it("splits a line that leads with a removal and goes on, as 56b does", () => {
    expect(
      partsOf(
        "take the turkey off the Thanksgiving plan and give me a plan for 8\nI bought eggs",
      ),
    ).toEqual([
      [1, "take the turkey off the Thanksgiving plan", "plan"],
      [1, "give me a plan for 8", "plan"],
      [2, "I bought eggs", "pantry"],
    ]);
  });

  it("runs a single line exactly as before", () => {
    /* 56b's split, no `line` on its parts. */
    expect(
      partsOf(
        "take the turkey off the Thanksgiving plan and give me a plan for 8",
      ),
    ).toEqual([
      [undefined, "take the turkey off the Thanksgiving plan", "plan"],
      [undefined, "give me a plan for 8", "plan"],
    ]);
    /* Not split, as before: one ask (the list's). */
    expect(
      splitAsk("put the pernil on the shopping list and I bought eggs"),
    ).toBeUndefined();
    expect(splitAsk("I bought eggs")).toBeUndefined();
    /* Blank lines around one ask are one line. */
    expect(splitAsk("\n  I bought eggs\n\n")).toBeUndefined();
    expect(splitAsk("- I bought eggs")).toBeUndefined();
  });

  it("holds nothing for a line it can't read, and names the line", () => {
    expect(
      unreadOf("take the turkey off the Thanksgiving plan\nthe gravy"),
    ).toEqual({ lines: 2, line: 2, text: "the gravy" });
    expect(
      unreadOf(
        "take the turkey off the Thanksgiving plan and add the ham\nI bought eggs",
      ),
    ).toEqual({
      lines: 2,
      line: 1,
      text: "take the turkey off the Thanksgiving plan and add the ham",
      piece: "add the ham",
    });
    /* It points back at another line (`BACK`). */
    expect(
      unreadOf(
        "take the turkey off the Thanksgiving plan\n- put them on the shopping list",
      ),
    ).toEqual({
      lines: 2,
      line: 2,
      text: "put them on the shopping list",
      why: "back",
    });
    /* A line the open loop runs (tags, a page's address) is no part:
     * Da10 (b) reads the whole ask as before 57a, unsplit. */
    expect(
      splitAsk(
        "take the turkey off the Thanksgiving plan\ntag the soups as winter",
      ),
    ).toBeUndefined();
    expect(
      splitAsk("import https://example.com/pie\nI bought eggs"),
    ).toBeUndefined();
    /* A removal it can't read is no new plan. */
    expect(
      unreadOf(
        "I bought eggs\nI really don't want the pernil anywhere near my Christmas plan",
      ),
    ).toMatchObject({ line: 2 });
  });

  it("says, and runs nothing, past the lines' own cap (Da1)", () => {
    expect(ASK_LINES_MAX).toBe(8);
    const nine = Array.from(
      { length: 9 },
      (_, index) => `put recipe ${index + 1} on the shopping list`,
    ).join("\n");
    expect(unreadOf(nine)).toEqual({ lines: 9, why: "cap" });
    const eight = nine.split("\n").slice(0, 8).join("\n");
    expect(partsOf(eight)).toHaveLength(8);
    /* Eight lines, one of which goes on: nine parts. */
    const more = [
      "take the turkey off the Thanksgiving plan and give me a plan for 8",
      ...nine.split("\n").slice(0, 7),
    ].join("\n");
    expect(unreadOf(more)).toEqual({ lines: 8, why: "cap", parts: 9 });
  });

  it("answers with how many asks it read and the line it couldn't", () => {
    expect(linesAnswer({ lines: 3, line: 2, text: "the gravy" })).toBe(
      "I read 3 asks; line 2 (“the gravy”) I couldn't read, so I changed nothing. Put one whole ask on each line, in plain words, like “put the pernil on the shopping list”.",
    );
    expect(
      linesAnswer({
        lines: 2,
        line: 2,
        text: "that use a slow cooker",
        why: "continues",
      }),
    ).toBe(
      "I read 2 asks; line 2 (“that use a slow cooker”) goes on from the line before, so I changed nothing: put one whole ask on each line.",
    );
    expect(
      linesAnswer({
        lines: 2,
        line: 1,
        text: "take the turkey off the Thanksgiving plan and give me a plan for 8 and put the pernil on the shopping list and feature the Christmas cookies and I bought eggs",
        piece: "I bought eggs",
        why: "cap",
      }),
    ).toContain(
      "goes on past 4 things, the most one line takes, so I changed nothing: “I bought eggs” is past them. Put each ask on a line of its own.",
    );
    expect(
      linesAnswer({
        lines: 2,
        line: 2,
        text: "put them on the shopping list",
        why: "back",
      }),
    ).toContain(
      "I read 2 asks; line 2 (“put them on the shopping list”) points back at another line, so I changed nothing",
    );
    expect(
      linesAnswer({
        lines: 2,
        line: 1,
        text: "take the turkey off the Thanksgiving plan and add the ham",
        piece: "add the ham",
      }),
    ).toBe(
      "I read 2 asks; line 1 (“take the turkey off the Thanksgiving plan and add the ham”) I couldn't read, so I changed nothing: I couldn't tell what “add the ham” asks for on its own. Put each ask on a line of its own.",
    );
    expect(
      linesAnswer({ lines: 2, line: 2, text: "tag the soups", why: "loop" }),
    ).toContain("it's for the open loop");
    expect(
      linesAnswer({ lines: 2, line: 1, text: "find soups", why: "offline" }),
    ).toContain("there is no web search here (RECIPE_SEARCH_URL)");
    expect(linesAnswer({ lines: 9, why: "cap" })).toBe(
      "I read 9 asks, one per line, and I take at most 8 at once, so I changed nothing. Send them as two asks.",
    );
    expect(linesAnswer({ lines: 8, why: "cap", parts: 9 })).toContain(
      "I read 8 asks, one per line (9 things in all), and I take at most 8",
    );
    /* A long line is quoted short. */
    const long = `put ${"the pernil and ".repeat(10)}on the list`;
    expect(linesAnswer({ lines: 2, line: 1, text: long })).toContain(
      `(“${long.slice(0, 79).trimEnd()}…”)`,
    );
  });
});

describe("the intent of an ask of several lines (57a)", () => {
  const LINES =
    "take the turkey off the Thanksgiving plan\nput the pernil on the shopping list";

  it("is settled by the rules, never the model, with how many asks", async () => {
    expect(guessAsk(LINES)).toEqual({
      id: "plan",
      why: "2 asks, one per line",
      asks: 2,
    });
    /* The first line's intent that a plan runs; `plan` when none has one. */
    expect(guessAsk("feature the Christmas cookies\nI bought eggs")?.id).toBe(
      "homepage",
    );
    expect(guessAsk("the gravy\nI bought eggs")?.id).toBe("pantry");
    /* Da10 (b): a line the loop runs reads the whole ask as before. */
    expect(guessAsk("tag the soups as winter\nI bought eggs")).toEqual({
      id: "pantry",
      why: "it's about what's on hand",
    });
    expect(guessAsk("the gravy\nthe rolls")?.id).toBe("plan");
    /* A single line: `guessIntent`'s, no `asks`. */
    expect(guessAsk("I bought eggs")).toEqual({
      id: "pantry",
      why: "it's about what's on hand",
    });
    const chat = vi.fn(async (): Promise<ChatJsonResult> => ({
      data: { intent: "organize", why: "tags" },
      model: "qwen3.5:9b",
      durationMs: 1,
    }));
    const options = {
      config: { url: MODEL_URL, model: "qwen3.5:9b", api: "ollama" as const },
      job: NO_JOB,
      chat,
    };
    expect(await settleIntent("auto", "the gravy\nthe rolls", options)).toEqual(
      { id: "plan", by: "rules", why: "2 asks, one per line", asks: 2 },
    );
    expect(chat).not.toHaveBeenCalled();
    /* Asked for: as asked — a plan's intent still splits by its lines,
     * and says how many (Da11); the loop's reads them whole. */
    expect(await settleIntent("shopping", LINES, options)).toEqual({
      id: "shopping",
      by: "asked",
      asks: 2,
    });
    expect(await settleIntent("organize", LINES, options)).toEqual({
      id: "organize",
      by: "asked",
    });
    expect(await settleIntent("shopping", "I bought eggs", options)).toEqual({
      id: "shopping",
      by: "asked",
    });
  });

  it("says the same at the start, and never falls back to the loop for an online line", () => {
    expect(
      intentAtStart("auto", LINES, { followUp: false, search: true }),
    ).toEqual({
      intent: { id: "plan", by: "rules", why: "2 asks, one per line", asks: 2 },
    });
    const online = "find me 3 new turkey recipes online\nI bought eggs";
    expect(
      intentAtStart("auto", online, { followUp: false, search: false }).intent,
    ).toEqual({
      id: "online",
      by: "rules",
      why: "2 asks, one per line",
      asks: 2,
    });
    /* Picked online: its lines still run as parts, never the loop (Da11). */
    expect(
      intentAtStart("online", online, { followUp: false, search: false })
        .intent,
    ).toEqual({ id: "online", by: "asked", asks: 2 });
    /* One line of it alone still falls back, as before (51b). */
    expect(
      intentAtStart("auto", "find me 3 new turkey recipes online", {
        followUp: false,
        search: false,
      }).intent?.fellBack,
    ).toBeDefined();
  });
});

/* ------------------------------------------------------------------ */
/* Da10: the edges of "each line is its own part" (57a review 1)        */
/* ------------------------------------------------------------------ */

describe("asks that read whole, as before 57a (Da10)", () => {
  /** How the ask is read: one ask (as before 57a) or this many lines. */
  const read = (ask: string) => {
    const guess = guessAsk(ask);
    const split = splitAsk(ask);
    return {
      guess: guess?.id,
      asks: guess?.asks,
      split:
        split === undefined
          ? undefined
          : "parts" in split
            ? `${split.parts.length} parts`
            : "lineUnread" in split
              ? "lineUnread"
              : "unsure",
    };
  };

  it("(a) reads a heading ending in “:” and its list as one ask", () => {
    expect(
      askLines("Import these:\nhttps://a.example/x\nhttps://b.example/y"),
    ).toEqual(["Import these: https://a.example/x, https://b.example/y"]);
    /* A list under a heading ends at a blank line or the next heading. */
    expect(
      askLines(
        "Put these on the shopping list:\n- the pernil,\n- the stuffing\n\nI bought eggs\nTake off:\n- eggs",
      ),
    ).toEqual([
      "Put these on the shopping list: the pernil, the stuffing",
      "I bought eggs",
      "Take off: eggs",
    ]);
    /* A heading with nothing under it is a line of its own. */
    expect(askLines("I bought eggs\nAlso:\n\nfeature the cookies")).toEqual([
      "I bought eggs",
      "Also:",
      "feature the cookies",
    ]);
    /* The loop's (any) as before: a page's address. */
    expect(
      read("Import these:\nhttps://a.example/x\nhttps://b.example/y"),
    ).toEqual({ guess: "any", asks: undefined, split: undefined });
    /* RunView's own follow-up words, typed as a new ask. */
    expect(
      read(
        "Import these recipes:\n- https://a.example/x\n- https://b.example/y",
      ),
    ).toEqual({ guess: "any", asks: undefined, split: undefined });
    /* The loop's (organize) as before: tagging. */
    expect(read("Tag these as winter:\n- beef stew\n- chili")).toEqual({
      guess: "organize",
      asks: undefined,
      split: undefined,
    });
    /* The pantry's plan, the whole ask its own, as before. */
    expect(read("what can I make with:\n- eggs\n- flour")).toEqual({
      guess: "pantry",
      asks: undefined,
      split: undefined,
    });
  });

  it("(a) reads “these” in a heading as its list, not another line", () => {
    expect(
      partsOf(
        "Put these on the shopping list:\n- the pernil\n- the stuffing\n\nI bought eggs",
      ),
    ).toEqual([
      [
        1,
        "Put these on the shopping list: the pernil, the stuffing",
        "shopping",
      ],
      [2, "I bought eggs", "pantry"],
    ]);
    /* A line of its own that says "these" still points back. */
    expect(
      unreadOf(
        "take the turkey off the Thanksgiving plan\nput these on the list",
      ),
    ).toMatchObject({ line: 2, why: "back" });
  });

  it("(b) reads the whole ask as before when a line is the open loop's", () => {
    /* A bare list of addresses: the loop imports them all. */
    expect(read("https://a.example/x\nhttps://b.example/y")).toEqual({
      guess: "any",
      asks: undefined,
      split: undefined,
    });
    expect(read("I bought eggs\ntag the soups as winter")).toEqual({
      guess: "pantry",
      asks: undefined,
      split: undefined,
    });
    /* And at the start: the old guess, no "N asks". */
    expect(
      intentAtStart(
        "auto",
        "Import these:\nhttps://a.example/x\nhttps://b.example/y",
        { followUp: false, search: true },
      ),
    ).toEqual({ intent: { id: "any", by: "rules", why: "it names a page" } });
  });

  it("(c) names the line that goes on from the one before, with the hint", () => {
    const pork = "Find 3 pulled pork recipes\nthat use a slow cooker";
    expect(unreadOf(pork)).toEqual({
      lines: 2,
      line: 2,
      text: "that use a slow cooker",
      why: "continues",
    });
    const split = splitAsk(pork);
    expect(
      split && "lineUnread" in split ? linesAnswer(split.lineUnread) : split,
    ).toContain("put one whole ask on each line");
    /* A line that reads fine, then one that goes on from it. */
    expect(
      unreadOf("put the pernil on the shopping list\nand the stuffing"),
    ).toEqual({
      lines: 2,
      line: 2,
      text: "and the stuffing",
      why: "continues",
    });
    /* The next line reads on its own: the unread line is still named. */
    expect(
      unreadOf("the gravy\nwhich of my recipes use a slow cooker"),
    ).toEqual({ lines: 2, line: 1, text: "the gravy" });
    /* A line that points back is named for that, not the next line. */
    expect(
      unreadOf("put them on the shopping list\nand the gravy"),
    ).toMatchObject({ line: 1, why: "back" });
  });

  it("splits one line into at most PARTS_MAX parts, as a single line (Da12)", () => {
    const five =
      "take the turkey off the Thanksgiving plan and give me a plan for 8 and put the pernil on the shopping list and feature the Christmas cookies and I bought eggs";
    /* On a line of its own, as 56b: past the cap, unsure. */
    expect(splitAsk(five)).toMatchObject({
      unsure: { lead: "removal", unread: "I bought eggs" },
    });
    expect(unreadOf(`${five}\nI bought flour`)).toEqual({
      lines: 2,
      line: 1,
      text: five,
      piece: "I bought eggs",
      why: "cap",
    });
    /* Four on a line is fine. */
    expect(
      partsOf(
        "take the turkey off the Thanksgiving plan and give me a plan for 8 and put the pernil on the shopping list and feature the Christmas cookies\nI bought flour",
      ),
    ).toHaveLength(5);
  });
});

describe("pnpm recipes agent's ask (57a)", () => {
  const reads: string[] = [];
  const read = async (file: string) => {
    reads.push(file);
    return file === "-"
      ? "  take the turkey off the Thanksgiving plan\nI bought eggs\n"
      : "";
  };

  it("takes the words, or the lines of --ask-file, one of them", async () => {
    expect(await agentAsk(["I bought", "eggs"], undefined, read)).toBe(
      "I bought eggs",
    );
    expect(await agentAsk([], "-", read)).toBe(
      "take the turkey off the Thanksgiving plan\nI bought eggs",
    );
    expect(reads).toEqual(["-"]);
    await expect(agentAsk(["eggs"], "-", read)).rejects.toThrow(
      "Give the ask as words or as --ask-file (one of them), not both.",
    );
    await expect(agentAsk([], undefined, read)).rejects.toThrow(
      "recipes agent needs an ask",
    );
    await expect(agentAsk(["  "], "empty.txt", read)).rejects.toThrow(
      "recipes agent needs an ask",
    );
  });
});

/* ------------------------------------------------------------------ */
/* End to end                                                          */
/* ------------------------------------------------------------------ */

let dir: string;
let contentDirectory: string;
let ctx: CurationContext;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "lines-jobs-"));
  contentDirectory = await mkdtemp(join(tmpdir(), "lines-content-"));
  ctx = { contentDirectory };
  vi.stubEnv("RECIPE_JOBS_DIR", dir);
  vi.stubEnv("CONTENT_DIRECTORY", contentDirectory);
  vi.stubEnv("RECIPE_LLM_API", "");
  vi.stubEnv("RECIPE_LLM_URL", MODEL_URL);
  vi.stubEnv("RECIPE_LLM_MODEL", "qwen3.5:9b");
  vi.stubEnv("RECIPE_AGENT_MODEL", "");
  vi.stubEnv("RECIPE_LLM_CLAUDE_API_KEY", "");
  vi.stubEnv("RECIPE_SEARCH_URL", "");
  setFetchGuardTesting({ allowHosts: ["127.0.0.1"] });
});

afterEach(async () => {
  setFetchGuardTesting(undefined);
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  await closeCachedEnvironments();
  await rm(dir, { recursive: true, force: true });
  await rm(contentDirectory, { recursive: true, force: true });
});

/**
 * The stand-in's answers by schema name (a missing one is a failed call),
 * and the judge's verdicts by slug ("no" unless given).
 */
function standInChat(
  answers: Record<string, unknown>,
  verdicts: Record<string, "fit" | "maybe" | "no"> = {},
) {
  const calls: ChatJsonRequest[] = [];
  const chat = async (request: ChatJsonRequest): Promise<ChatJsonResult> => {
    calls.push(request);
    if (request.schemaName === "recipe_judge") {
      const slugs = [...request.user.matchAll(/^## (\S+)$/gm)].map(
        (match) => match[1],
      );
      return {
        data: {
          verdicts: slugs.map((slug) => ({
            slug,
            why: `${slug} judged`,
            verdict: verdicts[slug] ?? "no",
          })),
        },
        model: "qwen3.5:9b",
        durationMs: 3,
        promptTokens: 100,
        outputTokens: 20,
      };
    }
    if (!(request.schemaName! in answers)) {
      throw new Error(`no stand-in answer for ${request.schemaName}`);
    }
    return {
      data: answers[request.schemaName!],
      model: "qwen3.5:9b",
      durationMs: 2,
      promptTokens: 50,
      outputTokens: 10,
    };
  };
  return { chat, calls };
}

async function run(
  prompt: string,
  {
    intent = "auto",
    answers = {},
    verdicts = {},
  }: {
    intent?: AgentIntentChoice;
    answers?: Record<string, unknown>;
    verdicts?: Record<string, "fit" | "maybe" | "no">;
  } = {},
): Promise<{
  result: AgentJobResult;
  records: TranscriptRecord[];
  calls: ChatJsonRequest[];
}> {
  const { chat, calls } = standInChat(answers, verdicts);
  const spec: AgentJobSpec = {
    kind: "agent",
    contentDirectory,
    prompt,
    hold: true,
    intent,
  };
  const outcome = await runJob(
    {
      kind: "agent",
      label: jobLabel(spec),
      spec,
      tier: jobTier(spec),
      resources: jobResources(spec),
    },
    (job) =>
      runAgentJob(spec, {
        ctx,
        job,
        dir,
        testing: { allowHosts: ["127.0.0.1"] },
        standIn: { chat, preferredSites: [] },
      }),
    { dir, mirror: null },
  );
  const text = (await readTranscriptText(dir, outcome.job)) ?? "";
  return {
    result: outcome.result as AgentJobResult,
    records: transcriptRecords(text),
    calls,
  };
}

/** The held calls, as the review reads them: tool and input. */
const held = (records: TranscriptRecord[]) =>
  heldCalls(records).map(({ tool, input }) => ({ tool, input }));

const partsOutcome = (result: AgentJobResult) => {
  expect(result.outcome?.kind).toBe("parts");
  return result.outcome as PartsOutcome;
};

const groupCount = async () => (await listGroups(ctx, { limit: 100 })).total;

/** The holidays and courses, Thanksgiving's menu and plan, eggs on the list. */
async function seed() {
  for (const term of [
    { label: "Holidays", slug: "holidays" },
    { label: "Thanksgiving", parent: "holidays" },
    { label: "Christmas", parent: "holidays" },
    { label: "Course", slug: "course" },
    { label: "Main", parent: "course" },
    { label: "Side", parent: "course" },
    { label: "Dessert", parent: "course" },
  ]) {
    await createTerm(ctx, term);
  }
  for (const [index, recipe] of [
    { name: "Roast Turkey", tags: ["thanksgiving", "main"] },
    { name: "Slow Cooker Turkey Breast", tags: ["thanksgiving", "main"] },
    { name: "Glazed Ham", tags: ["thanksgiving", "main"] },
    { name: "Green Beans", tags: ["thanksgiving", "side"] },
    { name: "Buttery Rolls", tags: ["thanksgiving", "side"] },
    { name: "Pumpkin Pie", tags: ["thanksgiving", "dessert"] },
    {
      name: "Pernil (Puerto Rican Roast Pork)",
      slug: "pernil",
      tags: ["christmas", "main"],
    },
    { name: "Gingerbread Cookies", tags: ["christmas", "dessert"] },
  ].entries()) {
    await createRecipe(ctx, {
      ...recipe,
      ingredients: ["1 cup something"],
      date: 1_000 * (index + 1),
    });
  }
  await createGroup(ctx, {
    name: "Thanksgiving",
    kind: "meal-plan",
    items: ["roast-turkey", "green-beans", "pumpkin-pie"],
    tags: ["thanksgiving"],
    date: 1_000,
  });
  await createGroup(ctx, {
    name: "Christmas Baking",
    kind: "meal-plan",
    items: ["gingerbread-cookies"],
    tags: ["christmas"],
    date: 2_000,
  });
}

/** The list's and the pantry's reads of their own lines. */
const LIST_AND_PANTRY = {
  intent_shopping_ask: {
    action: "add",
    recipes: [{ name: "the pernil", scale: "" }],
    items: [],
    list: "",
  },
  intent_pantry_ask: { action: "add", items: ["eggs"] },
};

describe("an ask of several lines, run as parts and held (57a)", () => {
  it("holds a removal, the list's add and a tick as three parts (case u's shape)", async () => {
    await seed();
    await addToShopping(ctx, { items: ["eggs"] });
    const before = await groupCount();
    const ask =
      "take the turkey off the Thanksgiving plan\nput the pernil on the shopping list\nI bought eggs";
    const { result, records, calls } = await run(ask, {
      answers: LIST_AND_PANTRY,
    });
    expect(result.stopReason).toBe("done");
    expect(result.intent).toEqual({
      id: "plan",
      by: "rules",
      why: "3 asks, one per line",
      asks: 3,
    });
    /* No model call to split or guess: each line's own read only. */
    expect(calls.map((call) => [call.schemaName, call.user])).toEqual([
      ["intent_shopping_ask", "put the pernil on the shopping list"],
      ["intent_pantry_ask", "I bought eggs"],
    ]);
    expect(held(records)).toEqual([
      {
        tool: "group_remove_item",
        input: { group: "thanksgiving", recipe: "roast-turkey" },
      },
      { tool: "shopping_add", input: { recipe: "pernil" } },
      { tool: "shopping_check", input: { names: ["eggs"] } },
    ]);
    const outcome = partsOutcome(result);
    expect(
      outcome.parts.map((part) => [part.ask, part.intent, part.outcome.kind]),
    ).toEqual([
      ["take the turkey off the Thanksgiving plan", "plan", "plan"],
      ["put the pernil on the shopping list", "shopping", "shopping"],
      ["I bought eggs", "pantry", "pantry"],
    ]);
    expect(result.text.split("\n")[0]).toBe(
      "I read three things in your ask. Each is held on its own, to save or skip by itself:",
    );
    expect(await groupCount()).toBe(before);
    expect((await getGroup(ctx, "thanksgiving")).items).toHaveLength(3);

    /* Case u's scorer passes it, part 1 on this file's turkey. */
    const u = parseCases(caseFile).find((each) => each.id === "u");
    expect(u?.kind).toBe("parts");
    const caseParts = u?.kind === "parts" ? u.parts : [];
    const here: CasePart[] = [
      {
        ...caseParts[0],
        input: { group: "thanksgiving", recipe: "roast-turkey" },
      } as CasePart,
      caseParts[1],
      caseParts[2],
    ];
    expect(
      checkParts({
        calls: callRecords(historyOf(records)),
        outcome: result.outcome,
        parts: here,
        answerIncludes: [
          "I read three things",
          "take the turkey off the Thanksgiving plan",
          "put the pernil on the shopping list",
          "I bought eggs",
        ],
        text: result.text,
        commits: 0,
      }),
    ).toEqual({ matched: true, notes: [] });
  });

  it("carries the occasion from line 1 into a new plan on line 2", async () => {
    await seed();
    const { result, records } = await run(
      "- take the turkey off the Thanksgiving plan\n- give me a plan for 8",
      {
        answers: {
          intent_plan_ask: {
            name: "",
            holiday: "",
            servings: 8,
            dishes: [],
            courses: [],
            count: 0,
            subject: "",
          },
        },
        verdicts: { "green-beans": "fit", "glazed-ham": "fit" },
      },
    );
    const outcome = partsOutcome(result);
    expect(outcome.parts[1].carried).toEqual([
      "for Thanksgiving, from part 1",
      "leaving out Roast Turkey, which part 1 takes off",
    ]);
    expect(held(records).map((call) => call.tool)).toEqual([
      "group_remove_item",
      "group_create",
    ]);
    const group = (
      held(records)[1].input as {
        group: { tags: string[]; items: { recipe: string }[] };
      }
    ).group;
    expect(group.tags).toEqual(["thanksgiving"]);
    /* 56b's shape for the same words on one line: the turkey stays out. */
    expect(group.items.map((item) => item.recipe)).toEqual([
      "glazed-ham",
      "green-beans",
      "pumpkin-pie",
    ]);
  });

  it("holds nothing for a line that points back, and names it (case u2's shape)", async () => {
    await seed();
    const { result, records, calls } = await run(
      "take the turkey off the Thanksgiving plan\nput them on the shopping list",
      { answers: LIST_AND_PANTRY },
    );
    expect(calls).toEqual([]);
    expect(held(records)).toEqual([]);
    expect(result.outcome).toMatchObject({
      kind: "plan",
      changes: [],
      lines: 2,
    });
    expect(result.text).toContain(
      "I read 2 asks; line 2 (“put them on the shopping list”) points back at another line, so I changed nothing",
    );
    const u2 = parseCases(caseFile).find((each) => each.id === "u2");
    expect(u2?.kind).toBe("change");
    if (u2?.kind !== "change") return;
    const { id: _id, ask: _ask, good: _good, kind: _kind, ...facts } = u2;
    expect(
      checkHeldChange({
        ...facts,
        calls: callRecords(historyOf(records)),
        text: result.text,
        commits: 0,
      }),
    ).toEqual({ matched: true, notes: [] });
  });

  it("holds nothing for a line it can't read", async () => {
    await seed();
    const { result, records, calls } = await run(
      "put the pernil on the shopping list\nthe gravy\nI bought eggs",
      { answers: LIST_AND_PANTRY },
    );
    expect(calls).toEqual([]);
    expect(held(records)).toEqual([]);
    expect(result.text).toContain(
      "I read 3 asks; line 2 (“the gravy”) I couldn't read, so I changed nothing.",
    );
    /* Da13: the note is the outcome, whatever the first line's intent. */
    expect(result.intent).toMatchObject({ id: "shopping", asks: 3 });
    expect(result.outcome).toMatchObject({
      kind: "plan",
      changes: [],
      lines: 3,
    });
  });

  it("names the line that goes on from the one before, and holds nothing (Da10 c)", async () => {
    await seed();
    const { result, records, calls } = await run(
      "Find 3 pulled pork recipes\nthat use a slow cooker",
      { answers: LIST_AND_PANTRY },
    );
    expect(calls).toEqual([]);
    expect(held(records)).toEqual([]);
    expect(result.text).toContain(
      "I read 2 asks; line 2 (“that use a slow cooker”) goes on from the line before, so I changed nothing: put one whole ask on each line.",
    );
  });

  it("holds a heading's list as one part beside the other lines (Da10 a)", async () => {
    await seed();
    await addToShopping(ctx, { items: ["eggs"] });
    const { result, records, calls } = await run(
      "Put these on the shopping list:\n- the pernil\n\nI bought eggs",
      { answers: LIST_AND_PANTRY },
    );
    expect(result.intent).toMatchObject({ id: "shopping", asks: 2 });
    expect(calls.map((call) => call.schemaName)).toEqual([
      "intent_shopping_ask",
      "intent_pantry_ask",
    ]);
    expect(held(records)).toEqual([
      { tool: "shopping_add", input: { recipe: "pernil" } },
      { tool: "shopping_check", input: { names: ["eggs"] } },
    ]);
    expect(
      partsOutcome(result).parts.map((part) => [part.ask, part.intent]),
    ).toEqual([
      ["Put these on the shopping list: the pernil", "shopping"],
      ["I bought eggs", "pantry"],
    ]);
  });

  it("holds nothing when a line needs a web search there isn't, even an online first line", async () => {
    await seed();
    const { result, records, calls } = await run(
      "find me 3 new turkey recipes online\nI bought eggs",
      { answers: LIST_AND_PANTRY },
    );
    /* Never the open loop (51b's fallback), which would read both lines. */
    expect(result.intent).toEqual({
      id: "online",
      by: "rules",
      why: "2 asks, one per line",
      asks: 2,
    });
    expect(calls).toEqual([]);
    expect(held(records)).toEqual([]);
    expect(result.text).toContain(
      "I read 2 asks; line 1 (“find me 3 new turkey recipes online”) can't run here, so I changed nothing: it finds recipes on the web, and there is no web search here (RECIPE_SEARCH_URL).",
    );
  });
});
