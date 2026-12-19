/*
 * A whole-day plan, dry (58e1): the planner core on a real collection, for
 * 58f's gap report.
 *
 *   pnpm exec tsx ./scripts/plan-days-dry.ts --content-dir <dir> --ask "…" [--json]
 *     [--days N] [--people N] [--slots lunch,dinner] [--start YYYY-MM-DD] [--seed N]
 *     [--no-calorie-default] [--meals-per-cook N] [--fixed slug,slug]
 *
 * **Read-only, and it opens no index**: it reads
 * `recipes/data/<slug>/recipe.json` straight off disk and the gram and
 * nutrition banks through their readers (which only read), so pointing it
 * at the live content repository is safe — it writes nothing anywhere.
 *
 * **No model.** The ask is read in code (`readDaysWords`, the days mode's
 * own first read); the flags override what it read. A component the ask
 * names is found by name in code (`resolveDish`), and its users by their
 * lines (`lineUsesDish`). A diet wish is not judged here (that is the
 * model's): it is listed as unjudged. 59c: a whole-day plan with no
 * calorie target takes the default's (`withCalorieDefault`, as the run
 * does with no My days saved) unless `--no-calorie-default` — and (60a) a
 * plan of one main meal that meal's share. `--meals-per-cook` stands in
 * for My days' cap (the ask's words win, as in a run). `--fixed` (65c)
 * places recipes by slug, each on the first free main meal, as a dish the
 * ask named — to see how the plan cooks one (its scale, its sides).
 *
 * Prints each day (meals, a person's totals against the targets), the
 * cooks, the shortfalls, and the pool's size by role and how much of it
 * can be counted — the gaps 58f fills — and one line of measures
 * (`planMeasures`): cooks, leftover meals, days meeting every target,
 * repeats and same-day repeats (by `sameDish`), shortfalls, time.
 */
import { readdir, readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import type { Recipe } from "recipe-website-common/controller/types";
import { readGramsBankEntries } from "recipe-website-common/controller/data/readGramsBank";
import { readNutritionBankData } from "recipe-website-common/controller/data/readNutritionBank";
import { gramsTableOf } from "recipe-website-common/util/gramsBank";
import { nutritionTableOfBank } from "recipe-website-common/util/nutritionBank";
import {
  amountWords,
  planDays,
  sameDish,
  type DaysPlan,
  type PlanNutrient,
  type PlanRole,
  type PoolDish,
} from "recipe-website-common/util/planDays";
import { kindReportLine } from "recipe-website-common/util/planKinds";
import { planPoolDish } from "recipe-website-common/util/planPool";
import {
  askSeed,
  componentCourse,
  daysPlanName,
  dietWishes,
  pageNotes,
  planKindWishes,
  readDaysWords,
  withCalorieDefault,
  wishTargets,
} from "../controller/agent/intents/planDays";
import { resolveDish } from "../controller/agent/intents/text";
import { servingsScale } from "recipe-website-common/util/servingsScale";

/**
 * One plan's measures (58e1's before/after): main cooks and side cooks,
 * meals eaten as leftovers, days meeting every daily target, a dish cooked
 * again within 7 days and one eaten twice in a day (by `sameDish`), and the
 * shortfalls said.
 */
function planMeasures(plan: DaysPlan, pool: readonly PoolDish[]) {
  const dishes = plan.days.flatMap((day) =>
    day.meals.flatMap((meal) => meal.dishes.map((dish) => ({ day, dish }))),
  );
  const cooked = dishes.filter(({ dish }) => dish.cook);
  let repeats = 0;
  cooked.forEach(({ day, dish }, index) => {
    if (
      cooked
        .slice(0, index)
        .some(
          (other) =>
            day.day - other.day.day < 7 && sameDish(other.dish.name, dish.name),
        )
    ) {
      repeats++;
    }
  });
  let sameDay = 0;
  for (const day of plan.days) {
    const names = day.meals.flatMap((meal) => meal.dishes.map((d) => d.name));
    names.forEach((name, index) => {
      if (names.slice(0, index).some((other) => sameDish(other, name))) {
        sameDay++;
      }
    });
  }
  const targeted = plan.days.filter((day) => Object.keys(day.meets).length > 0);
  const kcal = plan.days.map((day) => day.totals.kcal ?? 0);
  /* 60a: each dinner's calories a person (main and side), and the most
   * meals one lunch or dinner cook feeds. */
  const bySlug = new Map(pool.map((dish) => [dish.slug, dish]));
  const dinners = plan.days.flatMap((day) =>
    day.meals
      .filter((meal) => meal.meal === "dinner")
      .map((meal) =>
        Math.round(
          meal.dishes.reduce(
            (sum, dish) => sum + (bySlug.get(dish.slug)?.per.kcal ?? 0),
            0,
          ),
        ),
      ),
  );
  const mainCooks = plan.cooks.filter(
    (cook) =>
      !cook.component &&
      !cook.batch &&
      (cook.meal === "dinner" || cook.meal === "lunch"),
  );
  return {
    mainCooks: cooked.filter(({ dish }) => dish.part !== "side").length,
    sideCooks: cooked.filter(({ dish }) => dish.part === "side").length,
    leftoverMeals: dishes.filter(({ dish }) => dish.from && !dish.cook).length,
    targetsMet:
      targeted.length > 0
        ? `${targeted.filter((day) => Object.values(day.meets).every(Boolean)).length}/${targeted.length}`
        : "—",
    repeats,
    sameDay,
    shortfalls: plan.shortfalls.length,
    /* 59c: a day's calories a person, lowest to highest, and nice misses said. */
    kcal: `${Math.min(...kcal)}–${Math.max(...kcal)}`,
    unmet: plan.unmet?.length ?? 0,
    dinnerKcal:
      dinners.length > 0
        ? `${Math.min(...dinners)}–${Math.max(...dinners)}`
        : "—",
    dinners600to800: `${dinners.filter((k) => k >= 600 && k <= 800).length}/${dinners.length}`,
    mostMealsACook: Math.max(0, ...mainCooks.map((cook) => cook.meals)),
  };
}

function flag(args: string[], name: string): string | undefined {
  const at = args.indexOf(`--${name}`);
  return at >= 0 ? args[at + 1] : undefined;
}

async function main() {
  const args = process.argv.slice(2);
  const dir = flag(args, "content-dir");
  const ask = flag(args, "ask");
  if (!dir || !ask) {
    console.error(
      'usage: plan-days-dry.ts --content-dir <dir> --ask "…" [--json] [--days N] [--people N] [--slots a,b] [--start YYYY-MM-DD] [--seed N]',
    );
    process.exit(2);
  }
  const json = args.includes("--json");
  const contentDirectory = resolve(dir);
  const started = Date.now();
  const tables = {
    grams: gramsTableOf(await readGramsBankEntries(contentDirectory)),
    nutrition: nutritionTableOfBank(
      await readNutritionBankData(contentDirectory),
    ),
  };

  /* Every recipe, off disk. */
  const dataDir = join(contentDirectory, "recipes", "data");
  const recipes: { slug: string; recipe: Recipe }[] = [];
  for (const slug of (await readdir(dataDir)).sort()) {
    try {
      const recipe = JSON.parse(
        await readFile(join(dataDir, slug, "recipe.json"), "utf8"),
      ) as Recipe;
      recipes.push({ slug, recipe });
    } catch {
      /* Not a recipe directory. */
    }
  }

  /* The ask, read in code; the flags over it. */
  const capFlag = Number(flag(args, "meals-per-cook"));
  const read = readDaysWords(
    ask,
    new Date(),
    undefined,
    capFlag > 0 ? { mealsPerCook: Math.floor(capFlag) } : {},
  );
  const days = Number(flag(args, "days"));
  if (days > 0) read.days = Math.min(14, Math.floor(days));
  const people = Number(flag(args, "people"));
  if (people > 0) read.people = Math.floor(people);
  const slots = flag(args, "slots");
  if (slots) read.slots = slots.split(",").map((slot) => slot.trim());
  const start = flag(args, "start");
  if (start && /^\d{4}-\d{2}-\d{2}$/.test(start)) read.start = start;
  /* 59c (Dc3): the default calories, as a run with no My days takes them. */
  const withDefault = args.includes("--no-calorie-default")
    ? read
    : withCalorieDefault(read);
  read.wishes = withDefault.wishes;
  const seedFlag = Number(flag(args, "seed"));
  const seed =
    Number.isFinite(seedFlag) && seedFlag > 0 ? seedFlag : askSeed(ask);

  const bank = recipes.map(({ slug, recipe }) => ({
    slug,
    name: recipe.name,
    ...(recipe.tags ? { tags: recipe.tags } : {}),
  }));
  const components = read.components.flatMap((asked) => {
    const found = resolveDish(asked.name, bank, {
      course: "main",
      courseOf: componentCourse,
    });
    return found
      ? [{ asked, slug: found.slug, names: [asked.name, found.name] }]
      : [];
  });
  const pool: PoolDish[] = [];
  for (const { slug, recipe } of recipes) {
    const dish = planPoolDish(slug, recipe, tables, {
      components: components.map(({ slug: s, names }) => ({ slug: s, names })),
      desserts: read.desserts,
    });
    if (dish) pool.push(dish);
  }
  const startWeekday = new Date(`${read.start}T00:00:00Z`).getUTCDay();
  const targets = wishTargets(read.wishes);
  const planning = Date.now();
  const plan = planDays(
    {
      days: read.days,
      start: read.start,
      slots: read.slots,
      ...(read.weekendSlots ? { weekendSlots: read.weekendSlots } : {}),
      people: read.people,
      targets,
      fixed: (flag(args, "fixed") ?? "")
        .split(",")
        .map((slug) => slug.trim())
        .filter((slug) => pool.some((dish) => dish.slug === slug))
        .map((slug) => ({ slug })),
      components: components.map(({ asked, slug }) => ({
        slug,
        dishes: asked.dishes,
        ...(asked.meal ? { meal: asked.meal } : {}),
        ...(asked.weekday !== undefined
          ? { day: ((asked.weekday - startWeekday + 7) % 7) + 1 }
          : {}),
      })),
      leftovers: read.leftovers,
      leftoverDays: read.leftoverDays,
      ...(read.cookBudget ? { cookBudget: read.cookBudget } : {}),
      ...(read.mealsPerCook !== undefined
        ? { mealsPerCook: read.mealsPerCook }
        : {}),
      noRepeatDays: Math.min(7, read.days),
      seed,
      /* 63f: the kind-of-dish wishes ("fish twice"). */
      kinds: planKindWishes(read.wishes, read),
    },
    pool,
  );

  const roles: PlanRole[] = ["breakfast", "lunch", "dinner", "side", "snack"];
  const poolByRole = Object.fromEntries(
    roles.map((role) => {
      const list = pool.filter((dish) => dish.roles.includes(role));
      return [
        role,
        { all: list.length, counted: list.filter((d) => d.counted).length },
      ];
    }),
  );
  const report = {
    ask,
    name: daysPlanName(read),
    read: {
      days: read.days,
      start: read.start,
      people: read.people,
      slots: read.slots,
      ...(read.weekendSlots ? { weekendSlots: read.weekendSlots } : {}),
      leftovers: read.leftovers,
      ...(read.mealsPerCook !== undefined
        ? { mealsPerCook: read.mealsPerCook }
        : {}),
      components: components.map(({ asked, slug }) => ({
        name: asked.name,
        slug,
        dishes: asked.dishes,
      })),
      wishes: read.wishes.map((wish) => `${wish.text} (${wish.kind})`),
      unjudged: dietWishes(read.wishes, read).map((wish) => wish.text),
    },
    targets,
    pool: poolByRole,
    components: components.map(({ slug }) => ({
      slug,
      users: pool
        .filter((dish) => (dish.uses ?? []).includes(slug))
        .map((dish) => dish.slug),
    })),
    days: plan.days.map((day) => ({
      day: day.weekday,
      date: day.date,
      meals: Object.fromEntries(
        day.meals.map((meal) => [
          meal.meal,
          meal.dishes.map(
            (dish) =>
              `${dish.slug}${dish.from ? ` (from ${dish.from})` : ""}${dish.cook ? ` [${dish.cook}]` : ""}${dish.uncounted ? " (not counted)" : ""}`,
          ),
        ]),
      ),
      totals: day.totals,
      meets: day.meets,
    })),
    cooks: plan.cooks.length,
    measures: { ...planMeasures(plan, pool), planMs: Date.now() - planning },
    shortfalls: plan.shortfalls,
    score: plan.score,
    ms: Date.now() - started,
  };
  if (json) {
    console.log(JSON.stringify(report, null, 2));
    return;
  }
  console.log(`${report.name} — ${ask}`);
  console.log(
    `read: ${read.days} days from ${read.start}, ${read.people} ${read.people === 1 ? "person" : "people"}, ${read.slots.join(", ")}${read.leftovers ? ", leftovers" : ""}${read.mealsPerCook !== undefined ? `, a cook feeds up to ${read.mealsPerCook}` : ""}`,
  );
  console.log(`wishes: ${report.read.wishes.join("; ") || "none"}`);
  console.log(
    `pool: ${roles.map((role) => `${role} ${poolByRole[role].counted}/${poolByRole[role].all}`).join(" · ")} (counted/all)`,
  );
  for (const day of plan.days) {
    console.log(
      `\n${day.weekday} ${day.date}: ${[
        "kcal" as PlanNutrient,
        ...targets.map((t) => t.nutrient).filter((n) => n !== "kcal"),
      ]
        .filter((n, i, all) => all.indexOf(n) === i)
        .map((n) => amountWords(n, day.totals[n] ?? 0))
        .join(" · ")}`,
    );
    for (const meal of day.meals) {
      console.log(
        `  ${meal.meal}: ${meal.dishes.map((dish) => `${dish.name}${dish.from ? ` (from ${dish.from})` : ""}`).join(" + ")}`,
      );
    }
  }
  console.log(`\n${plan.cooks.length} cooks; score ${plan.score}`);
  /* 65c: each cook's portions and scale, as the plan's Cooking list says them. */
  const dishOf = new Map(pool.map((dish) => [dish.slug, dish]));
  for (const cook of plan.cooks) {
    const dish = dishOf.get(cook.slug);
    const scale = servingsScale(cook.portions, dish?.servings, {
      pieces: dish?.pieces === true,
    });
    console.log(
      `  cook ${plan.days[cook.day - 1]?.weekday ?? cook.day} ${cook.meal}: ${cook.name} ×${cook.portions} portions, ${cook.meals} meal${cook.meals === 1 ? "" : "s"}${scale ? ` (scale ${scale})` : ""}`,
    );
  }
  console.log(`measures: ${JSON.stringify(report.measures)}`);
  for (const kind of plan.kinds ?? []) {
    console.log(`= ${kindReportLine(kind)}`);
  }
  for (const line of plan.shortfalls) console.log(`- ${line}`);
  for (const line of plan.unmet ?? []) console.log(`~ ${line}`);
  /* 65c: what the plan read off the page labels. */
  for (const line of pageNotes(plan, pool)) console.log(`* ${line}`);
  console.log(`(${report.ms} ms)`);
}

void main();
