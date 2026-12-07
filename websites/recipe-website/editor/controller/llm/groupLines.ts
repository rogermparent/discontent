/**
 * "Add groups from the source" when the page's card has no group structure
 * (62n): the model reads the page's text and says which of the recipe's
 * OWN ingredient lines go under which of the page's headings. A constrained
 * task — its answer is headings and line numbers, never lines:
 *
 * - every line number once, in order (the groups are runs of the list as
 *   it is; nothing moves);
 * - a heading is the page's words: it must appear in the page's text
 *   (folded, without a trailing colon) — a heading the page does not have
 *   refuses the whole answer;
 * - the lines before the page's first heading may come under `""`, and
 *   only there;
 * - two groups at least, or it is no grouping.
 *
 * Anything else refuses the answer whole, with a warning that says why:
 * nothing half-checked reaches the form. Only the ingredient list is asked
 * (Dn2): steps' groups ride in the JSON-LD (`HowToSection`) or the card.
 *
 * One `chatJson` call in a `fill-groups` job, its model the 61b "other AI
 * tasks" choice for a fill (`taskModelAsk`); tests pass a stand-in `chat`.
 */
import { z } from "zod";
import type { SourceSection } from "recipe-website-common/util/lineGroups";
import { headingName, plainText } from "recipe-website-common/util/lineGroups";
import { fold } from "recipe-website-common/util/fold";
import { jobContext, type JobRun } from "../jobs/context";
import {
  chatJson,
  contextStep,
  estimateTokens,
  taskLlmConfig,
  type ChatJsonRequest,
  type ChatJsonResult,
  type LlmConfig,
} from "./client";
import { readerLabel } from "./readerLabel";

export const GROUPS_SCHEMA_NAME = "ingredient_groups";

/** The answer is small: a few headings and numbers. */
const GROUPS_ANSWER_TOKENS = 512;

/** The page text the model reads, at most (the card is near its start). */
export const GROUPS_PAGE_CHARS = 12_000;

/** One call, bounded: a person is waiting on the form. */
export const GROUPS_TIMEOUT_MS = 120_000;

export const GROUPS_JSON_SCHEMA = {
  type: "object",
  properties: {
    groups: {
      type: "array",
      items: {
        type: "object",
        properties: {
          heading: { type: "string" },
          lines: { type: "array", items: { type: "number" } },
        },
        required: ["heading", "lines"],
      },
    },
  },
  required: ["groups"],
} as const;

export const GROUPS_SYSTEM_PROMPT = `You find how a recipe page groups its ingredient list ("For the crust", "Filling", "To serve") and say which of the numbered ingredient lines go under each of the page's headings. Return JSON.

- "groups": a list of {"heading", "lines"}, in order. "heading" is copied exactly from the page's text. "lines" are line numbers as listed.
- Every line number appears exactly once, in order: the first group starts at line 0, and each group carries on where the one before ended.
- Lines that come before the page's first heading go in a first group with heading "".
- Never invent, merge or reword a heading; never add a line number that is not listed.
- When the page does not group its ingredients, answer {"groups": []}.`;

const AnswerSchema = z.object({
  groups: z.array(
    z.object({
      heading: z.string(),
      lines: z.array(z.number()),
    }),
  ),
});

/** The user message: the page's text, then the numbered lines. */
export function groupsUserPrompt(
  pageText: string,
  lines: readonly string[],
): string {
  return [
    "The page's text:",
    pageText.slice(0, GROUPS_PAGE_CHARS),
    "",
    "The recipe's ingredient lines, numbered:",
    ...lines.map((line, index) => `${index}. ${plainText(line)}`),
  ].join("\n");
}

/** Text as headings are looked for in the page: folded, spaces one. */
function findable(text: string): string {
  return fold(text)
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

/** What a checked answer is: the groups as text, or why there are none. */
export interface GroupsAnswer {
  sections?: SourceSection[];
  warnings: string[];
}

/**
 * Check an answer (see the module note): the groups as `SourceSection`s
 * made of the recipe's own lines, or none and why.
 */
export function checkGroupsAnswer(
  data: unknown,
  lines: readonly string[],
  pageText: string,
): GroupsAnswer {
  const refuse = (why: string): GroupsAnswer => ({
    warnings: [`The model's grouping was not used: ${why}.`],
  });
  const parsed = AnswerSchema.safeParse(data);
  if (!parsed.success) return refuse("its answer was not a list of groups");
  const groups = parsed.data.groups;
  if (groups.length === 0) return { warnings: [] };
  const order = groups.flatMap((group) => group.lines);
  if (
    order.length !== lines.length ||
    order.some((line, index) => line !== index)
  ) {
    const seen = new Set<number>();
    const twice = order.find((line) => seen.has(line) || !seen.add(line));
    const outside = order.find(
      (line) => !Number.isInteger(line) || line < 0 || line >= lines.length,
    );
    return refuse(
      outside !== undefined
        ? `it named line ${outside}, which is not one of the ${lines.length}`
        : twice !== undefined
          ? `it put line ${twice} in twice`
          : order.length < lines.length
            ? `it left out ${lines.length - order.length} of the ${lines.length} lines`
            : "its lines were out of order",
    );
  }
  if (groups.some((group) => group.lines.length === 0)) {
    return refuse("it gave a heading no lines");
  }
  const page = ` ${findable(pageText)} `;
  const sections: SourceSection[] = [];
  for (const [index, group] of groups.entries()) {
    const name = headingName(group.heading);
    if (!name) {
      if (index > 0) return refuse("it left a group after the first unnamed");
      sections.push({ lines: group.lines.map((line) => lines[line]) });
      continue;
    }
    const words = findable(name);
    if (!words || !page.includes(` ${words} `)) {
      return refuse(`the heading "${name}" is not on the page`);
    }
    sections.push({ name, lines: group.lines.map((line) => lines[line]) });
  }
  if (sections.length < 2) return { warnings: [] };
  return { sections, warnings: [] };
}

export interface GroupLinesOptions {
  /** Defaults to `taskLlmConfig()` (the job's chosen model, else the environment's). */
  config?: LlmConfig;
  job?: JobRun;
  signal?: AbortSignal;
  timeoutMs?: number;
  /** Tests: a stand-in for `chatJson` (never a real model in tests). */
  chat?: (request: ChatJsonRequest) => Promise<ChatJsonResult>;
}

export interface GroupLinesResult extends GroupsAnswer {
  /** Who answered ("local model qwen3:8b"), when a model was asked. */
  model?: string;
}

/**
 * Ask the model once to group `lines` as `pageText` does. No model, a
 * failed call or a refused answer is no sections and a warning; a cancel
 * (the job's signal) is rethrown.
 */
export async function groupLinesWithModel(
  lines: readonly string[],
  pageText: string,
  {
    config = taskLlmConfig(),
    job: run,
    signal: ownSignal,
    timeoutMs = GROUPS_TIMEOUT_MS,
    chat = chatJson,
  }: GroupLinesOptions = {},
): Promise<GroupLinesResult> {
  const job = jobContext(run);
  const { log } = job;
  const signal = ownSignal ?? job.signal;
  if (!config) {
    log.info("llm.groups", "no model configured — not asked");
    return {
      warnings: [
        "The page's card has no groups, and no model is configured in this editor to read them from its text.",
      ],
    };
  }
  const system = GROUPS_SYSTEM_PROMPT;
  const user = groupsUserPrompt(pageText, lines);
  const numCtx = contextStep(
    estimateTokens(system) + estimateTokens(user) + GROUPS_ANSWER_TOKENS,
  );
  const who = readerLabel(config);
  try {
    return await log.step(
      "llm.groups",
      { lines: lines.length },
      async (step) => {
        const result = await chat({
          step,
          system,
          user,
          schema: GROUPS_JSON_SCHEMA,
          schemaName: GROUPS_SCHEMA_NAME,
          config,
          numCtx,
          timeoutMs,
          signal,
          job,
        });
        const checked = checkGroupsAnswer(result.data, lines, pageText);
        step.set({ groups: checked.sections?.length ?? 0 });
        return {
          ...checked,
          model: readerLabel({
            model: result.model,
            api: result.api ?? config.api,
          }),
        };
      },
    );
  } catch (error) {
    if (signal?.aborted) throw error;
    const why = error instanceof Error ? error.message : String(error);
    return {
      model: who,
      warnings: [`The model's call failed: ${who} (${why}).`],
    };
  }
}
