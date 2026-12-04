"use client";

import { useId, useState, useTransition, type FormEvent } from "react";
import { Button } from "@discontent/component-library/components/ui/button";
import { Checkbox } from "@discontent/component-library/components/ui/checkbox";
import { Input } from "@discontent/component-library/components/ui/input";
import { Textarea } from "@discontent/component-library/components/ui/textarea";
import {
  MY_DAYS_COOKS_MAX,
  MY_DAYS_LEFTOVER_DAYS_MAX,
  MY_DAYS_MEALS_PER_COOK,
  MY_DAYS_PEOPLE_MAX,
  parseMyDays,
  type MyDays,
} from "recipe-editor/controller/agent/myDaysCheck";
import { resetMyDaysAction, saveMyDaysAction } from "./myDaysActions";

/** The meals offered as boxes, in a day's order; anything else is "Other". */
const MEALS = ["breakfast", "brunch", "lunch", "dinner", "snack"] as const;

const cap = (word: string) => word.charAt(0).toUpperCase() + word.slice(1);

/** The form's fields as typed. */
interface Draft {
  meals: string[];
  other: string;
  people: string;
  targets: string;
  targetsMust: boolean;
  calorieDefault: boolean;
  leftovers: boolean;
  leftoverDays: string;
  cooksPerWeek: string;
  mealsPerCook: number;
}

function draftOf(value: MyDays): Draft {
  return {
    meals: value.slots.filter((slot) =>
      (MEALS as readonly string[]).includes(slot),
    ),
    other: value.slots
      .filter((slot) => !(MEALS as readonly string[]).includes(slot))
      .join(", "),
    people: String(value.people),
    targets: value.targets.join("\n"),
    targetsMust: value.targetsMust,
    calorieDefault: value.calorieDefault,
    leftovers: value.leftovers,
    leftoverDays: String(value.leftoverDays),
    cooksPerWeek:
      value.cooksPerWeek === undefined ? "" : String(value.cooksPerWeek),
    mealsPerCook: value.mealsPerCook,
  };
}

/** The draft as `parseMyDays` takes it; a field typed as no number stays text, so the check names it. */
function valueOf(draft: Draft): Record<string, unknown> {
  const number = (text: string) =>
    /^\s*\d+\s*$/.test(text) ? Number(text) : text;
  return {
    slots: [
      ...MEALS.filter((meal) => draft.meals.includes(meal)),
      ...draft.other.split(",").map((slot) => slot.trim()),
    ].filter(Boolean),
    people: number(draft.people),
    targets: draft.targets.split("\n"),
    targetsMust: draft.targetsMust,
    calorieDefault: draft.calorieDefault,
    leftovers: draft.leftovers,
    leftoverDays: number(draft.leftoverDays),
    ...(draft.cooksPerWeek.trim()
      ? { cooksPerWeek: number(draft.cooksPerWeek) }
      : {}),
    mealsPerCook: draft.mealsPerCook,
  };
}

/** 60a (Da3): how many meals one cook feeds, as the form offers them. */
const MEALS_PER_COOK_WORDS: Readonly<Record<number, string>> = {
  2: "2 meals",
  3: "3 meals (the default)",
  4: "4 meals",
};

/**
 * Settings › My days (58e2): the meals in a day (and your own, "pre-workout"),
 * how many people, daily targets as wishes — and (59c) whether they are
 * musts, and whether a plan with no calorie target aims for about 2,000
 * kcal a day (60a: or a one-meal plan for its share) — leftovers, how long
 * they keep, (60a) how many meals one cook feeds, and a cook budget.
 * Checked as typed would be on the server
 * (`parseMyDays`); nothing is saved until Save.
 */
export function MyDaysForm({
  initial,
  saved: savedBefore,
}: {
  initial: MyDays;
  saved: boolean;
}) {
  const prefix = useId();
  const id = (name: string) => `${prefix}-${name}`;
  const [draft, setDraft] = useState<Draft>(() => draftOf(initial));
  const [saved, setSaved] = useState<Draft>(() => draftOf(initial));
  const [message, setMessage] = useState<{ text: string; ok: boolean }>();
  const [isSaved, setIsSaved] = useState(savedBefore);
  const [pending, startTransition] = useTransition();
  const reset = () =>
    startTransition(async () => {
      const result = await resetMyDaysAction();
      setMessage({ text: result.message, ok: result.ok });
      if (result.ok && result.myDays) {
        const next = draftOf(result.myDays);
        setDraft(next);
        setSaved(next);
        setIsSaved(false);
      }
    });
  const changed = JSON.stringify(draft) !== JSON.stringify(saved);
  const set = <K extends keyof Draft>(key: K, value: Draft[K]) =>
    setDraft((before) => ({ ...before, [key]: value }));

  const save = (event: FormEvent) => {
    event.preventDefault();
    const value = valueOf(draft);
    try {
      parseMyDays(value);
    } catch (error) {
      setMessage({
        text: error instanceof Error ? error.message : String(error),
        ok: false,
      });
      return;
    }
    startTransition(async () => {
      const result = await saveMyDaysAction(value);
      setMessage({ text: result.message, ok: result.ok });
      if (result.ok && result.myDays) {
        const next = draftOf(result.myDays);
        setDraft(next);
        setSaved(next);
        setIsSaved(true);
      }
    });
  };

  return (
    <form
      className="flex flex-col gap-5"
      data-testid="my-days-form"
      onSubmit={save}
      noValidate
    >
      {!isSaved && !message && (
        <p className="text-sm text-muted-foreground">
          Nothing saved yet: these are the planner&apos;s own defaults.
        </p>
      )}
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1 text-sm font-semibold">Meals in a day</legend>
        <div className="flex flex-wrap gap-x-5 gap-y-2">
          {MEALS.map((meal) => (
            <div key={meal} className="flex items-center gap-2">
              <Checkbox
                id={id(`meal-${meal}`)}
                checked={draft.meals.includes(meal)}
                onCheckedChange={(value) =>
                  set(
                    "meals",
                    value === true
                      ? [...draft.meals, meal]
                      : draft.meals.filter((each) => each !== meal),
                  )
                }
              />
              <label htmlFor={id(`meal-${meal}`)} className="text-sm">
                {cap(meal)}
              </label>
            </div>
          ))}
        </div>
        <label htmlFor={id("other")} className="text-sm">
          Other meals (your own names, with commas)
        </label>
        <Input
          id={id("other")}
          value={draft.other}
          onChange={(event) => set("other", event.target.value)}
          placeholder="pre-workout"
          autoComplete="off"
          className="max-w-sm"
        />
      </fieldset>

      <div className="flex flex-col gap-1">
        <label htmlFor={id("people")} className="text-sm font-semibold">
          People
        </label>
        <Input
          id={id("people")}
          type="number"
          inputMode="numeric"
          min={1}
          max={MY_DAYS_PEOPLE_MAX}
          value={draft.people}
          onChange={(event) => set("people", event.target.value)}
          className="w-24"
        />
      </div>

      <div className="flex flex-col gap-1">
        <label htmlFor={id("targets")} className="text-sm font-semibold">
          Daily targets
        </label>
        <p id={id("targets-hint")} className="text-xs text-muted-foreground">
          One a line, as you would say it: “about 2,000 calories a day”, “at
          least 120 g protein”, “at most 2,300 mg sodium”, “high fiber”. A plan
          uses each one whose nutrient its ask doesn&apos;t name.
        </p>
        <Textarea
          id={id("targets")}
          aria-describedby={id("targets-hint")}
          value={draft.targets}
          onChange={(event) => set("targets", event.target.value)}
          rows={4}
          className="max-w-xl"
        />
        <div className="mt-2 flex items-start gap-2">
          <Checkbox
            id={id("targets-must")}
            className="mt-0.5"
            checked={draft.targetsMust}
            onCheckedChange={(value) => set("targetsMust", value === true)}
            aria-describedby={id("targets-must-hint")}
          />
          <div className="flex flex-col gap-0.5">
            <label htmlFor={id("targets-must")} className="text-sm">
              Hold these targets as musts
            </label>
            <p
              id={id("targets-must-hint")}
              className="text-xs text-muted-foreground"
            >
              On: a plan holds to them where your recipes allow, and names each
              day that falls short. Off: nice to have — weighed, and said when
              missed. A plan&apos;s chip can change either.
            </p>
          </div>
        </div>
        <div className="mt-2 flex items-start gap-2">
          <Checkbox
            id={id("calorie-default")}
            className="mt-0.5"
            checked={draft.calorieDefault}
            onCheckedChange={(value) => set("calorieDefault", value === true)}
            aria-describedby={id("calorie-default-hint")}
          />
          <div className="flex flex-col gap-0.5">
            <label htmlFor={id("calorie-default")} className="text-sm">
              Aim for about 2,000 kcal a day when nothing says
            </label>
            <p
              id={id("calorie-default-hint")}
              className="text-xs text-muted-foreground"
            >
              A plan with dinner and another meal (breakfast, brunch or lunch)
              and no calorie target from its ask or these targets aims for
              1,900–2,100 kcal a person, nice to have, on a chip marked
              “default”. A plan of one meal aims each at its share: 600–800 kcal
              a dinner, 400–700 a lunch, 300–500 a breakfast. A calorie target
              above takes its place.
            </p>
          </div>
        </div>
      </div>

      <fieldset className="flex flex-col gap-3">
        <legend className="mb-1 text-sm font-semibold">Leftovers</legend>
        <div className="flex items-start gap-2">
          <Checkbox
            id={id("leftovers")}
            className="mt-0.5"
            checked={draft.leftovers}
            onCheckedChange={(value) => set("leftovers", value === true)}
            aria-describedby={id("leftovers-hint")}
          />
          <div className="flex flex-col gap-0.5">
            <label htmlFor={id("leftovers")} className="text-sm">
              Plan with leftovers
            </label>
            <p
              id={id("leftovers-hint")}
              className="text-xs text-muted-foreground"
            >
              A lunch or dinner may be an earlier one&apos;s leftovers — the
              next day&apos;s lunch, or another dinner — and a breakfast or
              snack that keeps is made once for a few days. Off: every meal is
              cooked.
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-end gap-5">
          <div className="flex flex-col gap-1">
            <label htmlFor={id("keep")} className="text-sm">
              Leftovers keep for (days)
            </label>
            <Input
              id={id("keep")}
              type="number"
              inputMode="numeric"
              min={1}
              max={MY_DAYS_LEFTOVER_DAYS_MAX}
              value={draft.leftoverDays}
              onChange={(event) => set("leftoverDays", event.target.value)}
              className="w-24"
            />
          </div>
          <div className="flex flex-col gap-1">
            <label htmlFor={id("cooks")} className="text-sm">
              Cooks a week (blank: no limit)
            </label>
            <Input
              id={id("cooks")}
              type="number"
              inputMode="numeric"
              min={1}
              max={MY_DAYS_COOKS_MAX}
              value={draft.cooksPerWeek}
              onChange={(event) => set("cooksPerWeek", event.target.value)}
              className="w-24"
            />
          </div>
        </div>
        <fieldset
          className="flex flex-col gap-1"
          aria-describedby={id("meals-per-cook-hint")}
          data-testid="my-days-meals-per-cook"
        >
          <legend className="text-sm">One cook feeds up to</legend>
          <div className="flex flex-wrap gap-x-5 gap-y-2 pt-1">
            {MY_DAYS_MEALS_PER_COOK.map((meals) => (
              <div key={meals} className="flex items-center gap-2">
                <input
                  type="radio"
                  id={id(`meals-per-cook-${meals}`)}
                  name={id("meals-per-cook")}
                  value={meals}
                  checked={draft.mealsPerCook === meals}
                  onChange={() => set("mealsPerCook", meals)}
                  className="size-4 shrink-0 accent-primary"
                />
                <label
                  htmlFor={id(`meals-per-cook-${meals}`)}
                  className="text-sm"
                >
                  {MEALS_PER_COOK_WORDS[meals]}
                </label>
              </div>
            ))}
          </div>
          <p
            id={id("meals-per-cook-hint")}
            className="text-xs text-muted-foreground"
          >
            A lunch or dinner cooked once and eaten again later. Past two meals,
            only when its recipe makes enough servings for each (a 6-serving
            chili for two feeds three). An ask can say its own (“cook once, eat
            three times”), and a cook budget lifts it.
          </p>
        </fieldset>
      </fieldset>

      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" disabled={pending || !changed}>
          Save
        </Button>
        {isSaved && (
          <Button
            type="button"
            variant="outline"
            disabled={pending}
            onClick={reset}
          >
            Use the defaults
          </Button>
        )}
        <p
          role="status"
          data-testid="my-days-status"
          className={`text-sm ${message && !message.ok ? "text-destructive" : "text-success"}`}
        >
          {message?.text}
        </p>
      </div>
    </form>
  );
}
