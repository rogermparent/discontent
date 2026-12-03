// @vitest-environment node
//
// Epic 58, 58b: "Ask the model for the missing" (`askNutrition`, D7) on a
// stand-in `chatJson` — never a real model. One call per ingredient with a
// JSON schema for what it lacks (nutrients per 100 g, a piece's weight, or
// both) and the bank's nearest foods as reference; every answer checked by
// 58a's `checkNutrients` / `checkEach`, a failing one a `problem`, never a
// value. And the `nutrition` job kind: its label, its GPU line, its words.

import { describe, expect, it } from "vitest";
import { nutritionTableOf } from "recipe-website-common/util/nutritionBank";
import {
  NUTRITION_SYSTEM_PROMPT,
  askNutrition,
  checkNutritionAnswer,
  nutritionJsonSchema,
  nutritionReferenceRows,
  nutritionUserPrompt,
  type NutritionModelAsk,
} from "../websites/recipe-website/editor/controller/llm/nutritionModel";
import type {
  ChatJsonRequest,
  ChatJsonResult,
  LlmConfig,
} from "../websites/recipe-website/editor/controller/llm/client";
import {
  JOB_HANDLERS,
  jobLabel,
  jobResources,
} from "../websites/recipe-website/editor/controller/jobs/kinds";
import {
  kindGroup,
  kindWords,
} from "../websites/recipe-website/editor/controller/jobs/attention";

const CONFIG: LlmConfig = {
  url: "http://127.0.0.1:1",
  model: "stand-in",
  api: "ollama",
};

const GOCHUJANG = {
  kcal: 195,
  fat: 1.6,
  satFat: 0.3,
  cholesterol: 0,
  sodium: 2400,
  carbs: 43,
  fiber: 2,
  sugars: 21,
  protein: 4.4,
  potassium: 300,
  calcium: 30,
  iron: 2,
};

/** Answers by ingredient; an Error is a failed call. */
function standIn(
  answers: Record<string, unknown>,
  asked: ChatJsonRequest[] = [],
): (request: ChatJsonRequest) => Promise<ChatJsonResult> {
  return async (request) => {
    asked.push(request);
    const key = /^Ingredient: "(.*)"/m.exec(request.user)?.[1] ?? "";
    if (answers[key] instanceof Error) throw answers[key] as Error;
    return {
      data: key in answers ? answers[key] : { nonsense: true },
      model: "stand-in",
      durationMs: 1,
    };
  };
}

const ask = (
  key: string,
  need: NutritionModelAsk["need"],
  word?: string,
): NutritionModelAsk => ({
  key,
  text: `2 ${key}`,
  need,
  ...(word ? { word } : {}),
});

describe("askNutrition (D7: one ingredient at a time, checked)", () => {
  it("asks each ingredient once, with a schema for what it lacks", async () => {
    const asked: ChatJsonRequest[] = [];
    const result = await askNutrition(
      [
        ask("gochujang", "nutrients"),
        ask("kale", "each", "bunch"),
        ask("dragonfruit", "both", "medium"),
      ],
      {
        config: CONFIG,
        table: nutritionTableOf(),
        chat: standIn(
          {
            gochujang: {
              per100g: { ...GOCHUJANG, alcohol: 0 },
              why: "like miso",
            },
            kale: { grams_each: 200, why: "a bunch" },
            dragonfruit: {
              per100g: {
                ...GOCHUJANG,
                kcal: 60,
                fat: 0.4,
                satFat: 0.1,
                sodium: 0,
                carbs: 13,
                fiber: 3,
                sugars: 8,
                protein: 1.2,
              },
              grams_each: 350,
              why: "a medium pitaya",
            },
          },
          asked,
        ),
      },
    );
    expect(result.warnings).toEqual([]);
    expect(result.answers).toEqual([
      { key: "gochujang", why: "like miso", per100g: GOCHUJANG },
      { key: "kale", why: "a bunch", each: { bunch: 200 } },
      expect.objectContaining({
        key: "dragonfruit",
        each: { medium: 350 },
        per100g: expect.objectContaining({ kcal: 60 }),
      }),
    ]);
    expect(asked).toHaveLength(3);
    expect(asked[0].system).toBe(NUTRITION_SYSTEM_PROMPT);
    expect(asked[0].schema.required).toEqual(["per100g", "why"]);
    expect(asked[1].schema.required).toEqual(["grams_each", "why"]);
    expect(asked[2].schema.required).toEqual(["grams_each", "per100g", "why"]);
    expect(asked[1].user).toContain("what one bunch weighs");
  });

  it("refuses an out-of-range answer and one whose energy doesn't add up, and keeps the others", async () => {
    const result = await askNutrition(
      [
        ask("gochujang", "nutrients"),
        ask("sambal", "nutrients"),
        ask("mirin", "nutrients"),
        ask("dashi", "nutrients"),
        ask("msg", "nutrients"),
        ask("kale", "each", "bunch"),
      ],
      {
        config: CONFIG,
        table: nutritionTableOf(),
        chat: standIn({
          /* Out of range: no 100 g holds 1,200 kcal. */
          gochujang: { per100g: { ...GOCHUJANG, kcal: 1200 } },
          /* Energy: 500 kcal from macros that give 200. */
          sambal: { per100g: { ...GOCHUJANG, kcal: 500 } },
          mirin: { per100g: null, why: "I don't know it" },
          dashi: new Error("connection refused"),
          kale: { grams_each: 20_000 },
        }),
      },
    );
    const [range, energy, none, failed, shape, piece] = result.answers;
    expect(range.per100g).toBeUndefined();
    expect(range.problem).toMatch(/refused its nutrients: calories over 900/);
    expect(energy.per100g).toBeUndefined();
    expect(energy.problem).toMatch(
      /500 kcal is not within 20% of the 200 kcal/,
    );
    expect(none.problem).toMatch(/the model says I don't know it/);
    expect(failed.problem).toMatch(/call failed \(connection refused\)/);
    expect(shape.problem).toBe("no nutrients given");
    expect(piece.each).toBeUndefined();
    expect(piece.problem).toMatch(/refused 20000 g a piece/);
  });

  it("checks one answer on its own", () => {
    expect(
      checkNutritionAnswer(ask("x", "nutrients"), "not an object"),
    ).toEqual({ key: "x", problem: "the answer wasn't in the shape asked" });
    expect(
      checkNutritionAnswer(ask("x", "nutrients"), { per100g: GOCHUJANG }),
    ).toEqual({ key: "x", per100g: GOCHUJANG });
  });

  it("says so when no model is set up", async () => {
    const result = await askNutrition([ask("gochujang", "nutrients")], {
      table: nutritionTableOf(),
    });
    expect(result.warnings[0]).toMatch(/No model/);
    expect(result.answers[0].problem).toMatch(/no model/);
  });

  it("carries the bank's nearest foods and the anchors, never the whole bank", () => {
    const rows = nutritionReferenceRows("sweet potato", nutritionTableOf());
    expect(rows.length).toBeLessThanOrEqual(8);
    expect(rows.map((row) => row.key)).toContain("butter");
    expect(rows.some((row) => row.key.includes("potato"))).toBe(true);
    const prompt = nutritionUserPrompt(
      ask("gochujang", "nutrients"),
      nutritionTableOf(),
    );
    expect(prompt).toMatch(/^Ingredient: "gochujang"\nLine: "2 gochujang"/);
    expect(prompt).toContain("- egg: kcal 143");
    expect(nutritionJsonSchema("nutrients").properties).not.toHaveProperty(
      "grams_each",
    );
  });
});

describe("the nutrition job kind", () => {
  const spec = {
    kind: "nutrition" as const,
    contentDirectory: "/c",
    slug: "bibimbap",
    asks: [ask("gochujang", "nutrients")],
  };

  it("has a handler, a label, the GPU line on a local model and none on Claude", () => {
    expect(JOB_HANDLERS).toHaveProperty("nutrition");
    expect(jobLabel(spec)).toBe(
      "look up nutrition for 1 ingredient of bibimbap",
    );
    expect(jobLabel({ ...spec, backend: "claude" })).toBe(
      "look up nutrition for 1 ingredient of bibimbap (Claude)",
    );
    expect(jobResources(spec)).toEqual(["gpu"]);
    expect(jobResources({ ...spec, backend: "claude" })).toEqual([]);
  });

  it("is a curator kind on /jobs, with its own words", () => {
    expect(kindWords("nutrition")).toBe("nutrition lookup");
    expect(kindWords("nutrition", 3)).toBe("3 nutrition lookups");
    expect(kindGroup("nutrition")).toBe("curator");
  });
});
