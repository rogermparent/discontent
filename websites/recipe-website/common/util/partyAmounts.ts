/**
 * How much to have in for a party: "12 people, 4 hours" as drinks, and those
 * as bottles, limes and ice to buy (`/drinks/party`).
 *
 * Pure and small, for the browser: the server reads each drink's recipe once
 * (`partyDrink.ts`), and everything here is counting. The amounts a person
 * are rules of thumb; `RULE_SOURCES` says whose, and each can be changed.
 */
import {
  addAmounts,
  formatAmount,
  millilitres,
  scaleAmount,
  type Amount,
} from "./ingredientAmount";
import { BOTTLE_ML } from "./liquids";
import { OUNCES_IN_ONE, type Citrus } from "./round";

export const ML_PER_FL_OZ = 29.5735;

/** What it is all counted from. */
export interface PartyRules {
  /** Drinks a person has in the first hour, and in each hour after it. */
  firstHour: number;
  laterHours: number;
  /** Pounds of ice a person, for the glasses and to chill the bottles. */
  ice: number;
  /** Ounces in a glass of wine. */
  wine: number;
  /** Ounces of spirit in a drink with no recipe. */
  spirit: number;
  /** Ounces of mixer "to top" a drink whose recipe gives no amount. */
  topUp: number;
}

export const PARTY_RULES: PartyRules = {
  firstHour: 2,
  laterHours: 1,
  ice: 2,
  wine: 5,
  spirit: 2,
  topUp: 4,
};

/** Who says so, read 25 Dec 2026. */
export const RULE_SOURCES = {
  food52:
    "https://food52.com/blog/14665-never-run-out-of-alcohol-at-your-party-again",
  testKitchen:
    "https://www.americastestkitchen.com/articles/6701-how-much-alcohol-should-i-buy-for-a-party",
  reddyIce: "https://www.reddyice.com/how-much-ice-you-need-for-a-party",
} as const;

/** One thing a recipe asks for, in the amount of the recipe as written. */
export type PartyNeed =
  | {
      /** `bottle`: sold by the 750 ml bottle. `fizz`: by the liter. */
      kind: "bottle" | "fizz" | "other";
      key: string;
      name: string;
      amount: Amount;
      /** "Tonic water, to top": no amount, so the rule's. */
      topUp?: true;
    }
  | {
      kind: "fruit";
      key: Citrus;
      /** Ounces of its juice. */
      juice?: number;
      /** Fruits, or parts of one: a wedge is an eighth. */
      pieces?: number;
    }
  | {
      /** Another recipe, `key` its slug: "lavender syrup". */
      kind: "made";
      key: string;
      name: string;
      amount: Amount;
      /** Batches of it, where the line counts those. */
      batches?: number;
    };

export interface PartyDrink {
  /** Its recipe's slug, or a `HOUSE` id. */
  id: string;
  name: string;
  zeroProof: boolean;
  /** Glasses the recipe pours; `guessed` for a pitcher or a bowl. */
  glasses: number;
  guessed?: true;
  needs: PartyNeed[];
}

export interface PartyMade {
  slug: string;
  name: string;
  /** What a batch makes, where its yield says so in cups or ounces. */
  ounces?: number;
  needs: PartyNeed[];
}

/** One thing served: a count typed in, or its even share of the rest. */
export interface PartyItem {
  id: string;
  count?: number;
}

export interface PartyPlan {
  /** Everyone, and how many of them aren't drinking alcohol. */
  people: number;
  sober: number;
  hours: number;
  /** A small glass of something sparkling for everyone, on top. */
  toast: boolean;
  items: PartyItem[];
  /** Only what differs from `PARTY_RULES`. */
  rules: Partial<PartyRules>;
  /** Lines of the buying list left off it, by `BuyLine.key`. */
  off: string[];
}

const fluid = (ounces: number): Amount => ({
  parts: [{ qty: ounces, unit: "fl oz", family: "us-volume", ounces: true }],
});

/** What needs no recipe, at these rules. */
export function houseDrinks(rules: PartyRules): PartyDrink[] {
  const one = { glasses: 1, zeroProof: false };
  return [
    {
      ...one,
      id: "house:wine",
      name: "Wine",
      needs: [
        {
          kind: "bottle",
          key: "wine",
          name: "wine",
          amount: fluid(rules.wine),
        },
      ],
    },
    {
      ...one,
      id: "house:sparkling",
      name: "Sparkling wine",
      needs: [
        {
          kind: "bottle",
          key: "sparkling wine",
          name: "sparkling wine",
          amount: fluid(rules.wine),
        },
      ],
    },
    {
      ...one,
      id: "house:beer",
      name: "Beer",
      needs: [
        {
          kind: "other",
          key: "beer",
          name: "beer",
          amount: { parts: [{ qty: 1, unit: "bottle", family: "container" }] },
        },
      ],
    },
    {
      ...one,
      id: "house:spirits",
      name: "Spirits and mixers",
      needs: [
        {
          kind: "bottle",
          key: "spirits",
          name: "spirits",
          amount: fluid(rules.spirit),
        },
        {
          kind: "fizz",
          key: "mixers",
          name: "mixers",
          amount: { parts: [] },
          topUp: true,
        },
        { kind: "fruit", key: "lime", pieces: 1 / 8 },
      ],
    },
    {
      ...one,
      id: "house:soft",
      name: "Soft drinks",
      zeroProof: true,
      needs: [
        {
          kind: "other",
          key: "soft drinks",
          name: "soft drinks",
          amount: { parts: [{ qty: 1, unit: "can", family: "container" }] },
        },
      ],
    },
  ];
}

/** A party before anything is said about it. */
export const NEW_PARTY: PartyPlan = {
  people: 12,
  sober: 0,
  hours: 4,
  toast: false,
  items: ["wine", "beer", "spirits", "soft"].map((id) => ({
    id: `house:${id}`,
  })),
  rules: {},
  off: [],
};

export const rulesOf = (plan: Pick<PartyPlan, "rules">): PartyRules => ({
  ...PARTY_RULES,
  ...plan.rules,
});

/** Drinks one person has over the whole party. */
export function drinksEach(hours: number, rules: PartyRules): number {
  return (
    rules.firstHour * Math.min(1, hours) +
    rules.laterHours * Math.max(0, hours - 1)
  );
}

/** `total` shared out: typed counts stand, the others split what is left. */
function shareOut(total: number, items: readonly PartyItem[]): number[] {
  const open = items.filter(({ count }) => count === undefined).length;
  const typed = items.reduce((sum, { count }) => sum + (count ?? 0), 0);
  const left = Math.max(0, total - typed);
  let seen = 0;
  return items.map(({ count }) => {
    if (count !== undefined) return count;
    seen += 1;
    return Math.floor(left / open) + (seen <= left % open ? 1 : 0);
  });
}

export interface PartyRow {
  drink: PartyDrink;
  count: number;
  /** Typed in, not its share. */
  typed: boolean;
}

export interface BuyLine {
  key: string;
  /** As it goes on the shopping list: "3 bottles gin". */
  text: string;
  /** Why that many: "for 14 oz of juice". */
  note?: string;
}

export interface Party {
  /** What the rules come to, and what the rows add up to. */
  alcohol: { wanted: number; planned: number };
  zeroProof: { wanted: number; planned: number };
  each: number;
  rows: PartyRow[];
  /** To make ahead, and how much. */
  make: { slug: string; name: string; text: string }[];
  buy: BuyLine[];
}

const TOAST_OUNCES = 4;
const FRUITS: Citrus[] = ["lime", "lemon", "orange", "grapefruit"];
/** A hair over from adding thirds is still that many. */
const up = (value: number) => Math.max(0, Math.ceil(value - 0.01));
const plural = (count: number, one: string, many = `${one}s`) =>
  `${count} ${count === 1 ? one : many}`;
const about = (ounces: number) =>
  `${ounces < 10 ? up(ounces * 2) / 2 : up(ounces)} oz`;

interface Tally {
  kind: "bottle" | "fizz" | "other";
  key: string;
  name: string;
  amounts: Amount[];
}

/** One tally as a line to buy. */
function buyLine({ kind, key, name, amounts }: Tally): BuyLine {
  const amount = addAmounts(...amounts);
  if (amount.parts.length === 0) return { key, text: name };
  let ml = 0;
  let whole = 0;
  let rest = false;
  for (const part of amount.parts) {
    const poured = millilitres(part);
    if (poured !== undefined) ml += poured;
    else if (part.unit === "bottle") {
      const size = part.size && millilitres(part.size);
      whole += part.qty * (size ? size / BOTTLE_ML : 1);
    } else rest = true;
  }
  if (!rest && kind === "bottle") {
    const bottles = up(whole + ml / BOTTLE_ML);
    return {
      key,
      text: `${plural(bottles, "bottle")} ${name}`,
      ...(ml > 0 ? { note: `for ${about(ml / ML_PER_FL_OZ)}` } : {}),
    };
  }
  if (!rest && whole === 0 && ml > 0) {
    if (key === "beer") {
      return {
        key,
        text: `${plural(up(ml / ML_PER_FL_OZ / 12), "bottle")} beer`,
      };
    }
    if (kind === "fizz") {
      return {
        key,
        text: `${plural(up(ml / 1000), "liter")} ${name}`,
        note: `for ${about(ml / ML_PER_FL_OZ)}`,
      };
    }
  }
  /* Eggs, cans and sprigs are bought whole; a cup of sugar needn't be. */
  const parts = amount.parts.map((part) =>
    part.family === "count" || part.family === "container"
      ? { ...part, qty: up(part.qty) }
      : part.ounces && part.qty > 4
        ? { ...part, qty: up(part.qty) }
        : part,
  );
  return { key, text: `${formatAmount({ parts })} ${name}` };
}

export function makeParty(
  plan: PartyPlan,
  drinks: ReadonlyMap<string, PartyDrink>,
  made: Readonly<Record<string, PartyMade>>,
): Party {
  const rules = rulesOf(plan);
  const house = new Map(houseDrinks(rules).map((drink) => [drink.id, drink]));
  const each = drinksEach(plan.hours, rules);
  const sober = Math.min(plan.sober, plan.people);
  const items = plan.items.flatMap((item) => {
    const drink = house.get(item.id) ?? drinks.get(item.id);
    return drink ? [{ item, drink }] : [];
  });
  const side = (zeroProof: boolean, people: number) => {
    const mine = items.filter(({ drink }) => drink.zeroProof === zeroProof);
    const wanted = up(people * each);
    const counts = shareOut(
      wanted,
      mine.map(({ item }) => item),
    );
    return {
      wanted,
      planned: counts.reduce((sum, count) => sum + count, 0),
      rows: mine.map(({ item, drink }, i) => ({
        drink,
        count: counts[i],
        typed: item.count !== undefined,
      })),
    };
  };
  const alcohol = side(false, plan.people - sober);
  const zeroProof = side(true, sober);
  const rows = [...alcohol.rows, ...zeroProof.rows];

  const tallies = new Map<string, Tally>();
  const fruit = new Map<Citrus, { juice: number; pieces: number }>();
  const toMake = new Map<
    string,
    { name: string; amounts: Amount[]; batches: number }
  >();
  const take = (needs: readonly PartyNeed[], factor: number) => {
    for (const need of needs) {
      if (need.kind === "fruit") {
        const had = fruit.get(need.key) ?? { juice: 0, pieces: 0 };
        fruit.set(need.key, {
          juice: had.juice + (need.juice ?? 0) * factor,
          pieces: had.pieces + (need.pieces ?? 0) * factor,
        });
        continue;
      }
      const amount = scaleAmount(
        need.kind !== "made" && need.topUp ? fluid(rules.topUp) : need.amount,
        factor,
      );
      if (need.kind === "made") {
        const had = toMake.get(need.key);
        toMake.set(need.key, {
          name: need.name,
          amounts: [
            ...(had?.amounts ?? []),
            ...(need.batches === undefined ? [amount] : []),
          ],
          batches: (had?.batches ?? 0) + (need.batches ?? 0) * factor,
        });
        continue;
      }
      const had = tallies.get(need.key);
      if (had) had.amounts.push(amount);
      else
        tallies.set(need.key, {
          kind: need.kind,
          key: need.key,
          name: need.name,
          amounts: [amount],
        });
    }
  };
  for (const { drink, count } of rows) {
    if (count > 0) take(drink.needs, count / drink.glasses);
  }
  if (plan.toast) {
    const toast = (key: string, people: number) =>
      take(
        [{ kind: "bottle", key, name: key, amount: fluid(TOAST_OUNCES) }],
        people,
      );
    if (plan.people > sober) toast("sparkling wine", plan.people - sober);
    if (sober > 0) toast("sparkling cider", sober);
  }

  const make: Party["make"] = [];
  for (const [slug, { name, amounts, batches }] of toMake) {
    const recipe = made[slug];
    const amount = addAmounts(...amounts);
    const ounces =
      amount.parts.reduce((sum, part) => sum + (millilitres(part) ?? 0), 0) /
      ML_PER_FL_OZ;
    const measured = amount.parts.every(
      (part) => millilitres(part) !== undefined,
    );
    /* Whole batches; how many only when its yield can be read. */
    const count =
      amount.parts.length === 0
        ? Math.max(1, up(batches))
        : measured && recipe?.ounces
          ? up(batches + ounces / recipe.ounces)
          : undefined;
    if (recipe && count !== undefined) {
      make.push({
        slug,
        name: recipe.name,
        text: `${plural(count, "batch", "batches")}${ounces > 0 ? `, for ${about(ounces)}` : ""}`,
      });
      take(recipe.needs, count);
    } else {
      const line = buyLine({ kind: "other", key: slug, name, amounts });
      tallies.set(`made:${slug}`, {
        kind: "other",
        key: `made:${slug}`,
        name,
        amounts,
      });
      if (recipe) {
        make.push({
          slug,
          name: recipe.name,
          text: line.text === name ? "enough for these" : formatAmount(amount),
        });
      }
    }
  }

  const byKind = (kind: Tally["kind"]) =>
    [...tallies.values()].filter((tally) => tally.kind === kind).map(buyLine);
  const buy: BuyLine[] = [
    ...byKind("bottle"),
    ...byKind("fizz"),
    ...FRUITS.flatMap((key): BuyLine[] => {
      const need = fruit.get(key);
      if (!need || need.juice + need.pieces <= 0) return [];
      const why = [
        need.juice > 0 ? `${about(need.juice)} of juice` : "",
        need.pieces > 0 ? "cutting up" : "",
      ].filter(Boolean);
      return [
        {
          key,
          text: plural(up(need.juice / OUNCES_IN_ONE[key] + need.pieces), key),
          note: `for ${why.join(" and ")}`,
        },
      ];
    }),
    ...byKind("other"),
  ];
  const ice = up(plan.people * rules.ice);
  if (ice > 0) {
    buy.push({
      key: "ice",
      text: `${ice} lb ice`,
      note: `${plural(up(ice / 10), "bag")} of 10 lb`,
    });
  }
  return {
    alcohol: { wanted: alcohol.wanted, planned: alcohol.planned },
    zeroProof: { wanted: zeroProof.wanted, planned: zeroProof.planned },
    each,
    rows,
    make,
    buy,
  };
}
