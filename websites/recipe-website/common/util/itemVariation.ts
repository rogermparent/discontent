/**
 * 65k: a plan row's variation of its recipe — which option of a `choice`
 * set, or which side of an "X or Y" line, this row cooks
 * (`GroupItem.variation`). Roger's ask: Classic Linzer Cookies twice in one
 * plan, a batch of almonds and a batch of pistachios.
 *
 * A row's `picks` is the recipe page's own `Picks` (45e): the same keys and
 * slugs `?pick=` carries, so the row's link opens the recipe on its
 * variation with nothing new to read. Everything here reads only the
 * `Choices` model (`readVariations` makes it on the server), so it is
 * light enough for the browser.
 */
import type { GroupItem } from "../controller/types";
import {
  formatPickParam,
  PICK_PARAM,
  type Choices,
  type Picks,
} from "./alternatives";
import {
  cleanFillValue,
  FILL_PARAM,
  formatFillParams,
  type FillDef,
  type Fills,
} from "./fills";

/** One thing a row can pick, as the form and the readers list it. */
export interface VariationView {
  key: string;
  /** "Then make" for a set, "almonds or pistachios" for a line. */
  label: string;
  kind: "choice" | "or";
  options: Array<{ slug: string; label: string }>;
}

/** The recipe's variations: its `choice` sets, then its "X or Y" lines. */
export function variationsOf(choices: Choices): VariationView[] {
  return [
    ...choices.sets.map((set): VariationView => ({
      key: set.key,
      label: set.label,
      kind: "choice",
      options: set.options.map(({ slug, label }) => ({ slug, label })),
    })),
    ...(choices.lines ?? []).map((line): VariationView => ({
      key: line.key,
      label: line.label,
      kind: "or",
      options: line.sides.map(({ slug, label }) => ({ slug, label })),
    })),
  ];
}

/**
 * A row's picks against the recipe: the ones it has (`known`, in the
 * recipe's order) and the ones it no longer has (`stale`, `key:slug` as
 * stored). A set's "all" is never a row's: a row cooks one path.
 */
export function checkPicks(
  variations: readonly VariationView[],
  picks: Picks | undefined,
): { known: Picks; stale: string[] } {
  const known: Picks = {};
  const stale: string[] = [];
  const byKey = new Map(variations.map((each) => [each.key, each]));
  for (const [key, slug] of Object.entries(picks ?? {})) {
    const variation = byKey.get(key);
    if (variation?.options.some((option) => option.slug === slug)) {
      known[key] = slug;
    } else stale.push(`${key}:${slug}`);
  }
  const ordered: Picks = {};
  for (const each of variations) {
    if (known[each.key] !== undefined) ordered[each.key] = known[each.key];
  }
  return { known: ordered, stale };
}

/** The picked options' labels, in the recipe's order: `["pistachios"]`. */
export function pickedLabels(
  variations: readonly VariationView[],
  picks: Picks | undefined,
): string[] {
  return variations.flatMap((each) => {
    const slug = picks?.[each.key];
    const option = each.options.find((candidate) => candidate.slug === slug);
    return option ? [option.label] : [];
  });
}

/** A stored `key:slug` as words: `almonds-or-pistachios:pistachios` → "pistachios". */
export function staleLabel(part: string): string {
  const slug = part.slice(part.indexOf(":") + 1);
  return slug.replace(/-/g, " ");
}

/** 65k2: a fill-in as the form lists it. */
export interface FillView {
  key: string;
  name: string;
  /** The line's own words: the field's placeholder. */
  default: string;
}

/** The recipe's fill-ins, for the form. */
export function fillsOf(choices: Choices): FillView[] {
  return (choices.fills ?? []).map((def) => ({
    key: def.key,
    name: def.name,
    default: def.default,
  }));
}

/**
 * A row's fills against the recipe (65k2): the ones it has, cleaned (a
 * value equal to the default is none), and the keys it no longer has.
 */
export function checkFills(
  defs: readonly Pick<FillDef, "key" | "default">[],
  fills: Fills | undefined,
): { known: Fills; stale: string[] } {
  const known: Fills = {};
  const stale: string[] = [];
  for (const [key, raw] of Object.entries(fills ?? {})) {
    const value = cleanFillValue(raw);
    if (!value) continue;
    const def = defs.find((each) => each.key === key);
    if (!def) stale.push(key);
    else if (value !== def.default) known[key] = value;
  }
  return { known, stale };
}

/**
 * The batch's name by default (65k2): its picks' and fills' words, in the
 * recipe's order, joined — "almonds + apricot". Roger's "almond +
 * raspberry" is a typed `variation.label`.
 */
export function defaultVariationLabel(
  choices: Choices,
  variation: GroupItem["variation"],
): string {
  const variations = variationsOf(choices);
  const { known } = checkPicks(variations, variation?.picks);
  const fills = checkFills(choices.fills ?? [], variation?.fills).known;
  return [
    ...pickedLabels(variations, known),
    ...(choices.fills ?? []).flatMap((def) =>
      fills[def.key] ? [fills[def.key]] : [],
    ),
  ].join(" + ");
}

/** What a plan row shows and links with, for its variation. */
export interface ItemVariationView {
  /** "pistachios", "almond + raspberry". */
  label?: string;
  /** The `?pick=` value that opens the recipe on it. */
  param?: string;
  /**
   * 65k2: the whole query for it — `pick=…&fill=jam%3Aapricot` — encoded,
   * each fill capped (`FILL_VALUE_MAX`).
   */
  query?: string;
  /**
   * The picks the recipe no longer has, as words — the row reads the
   * recipe as written for them and says so.
   */
  stale?: string[];
}

/** A row's variation against its recipe; `undefined` when it has none. */
export function itemVariationView(
  choices: Choices,
  item: Pick<GroupItem, "variation">,
): ItemVariationView | undefined {
  const variation = item.variation;
  const picks = variation?.picks ?? {};
  const fills = variation?.fills ?? {};
  if (
    Object.keys(picks).length === 0 &&
    Object.keys(fills).length === 0 &&
    !variation?.label
  ) {
    return undefined;
  }
  const variations = variationsOf(choices);
  const { known, stale } = checkPicks(variations, picks);
  const filled = checkFills(choices.fills ?? [], fills);
  const param = formatPickParam(choices, known);
  const label =
    variation?.label?.trim() ||
    defaultVariationLabel(choices, { picks: known, fills: filled.known });
  const query = [
    ...(param ? [`${PICK_PARAM}=${encodeURIComponent(param)}`] : []),
    ...formatFillParams(filled.known).map(
      (each) => `${FILL_PARAM}=${encodeURIComponent(each)}`,
    ),
  ].join("&");
  const staleWords = [
    ...stale.map(staleLabel),
    ...filled.stale.map((key) => key.replace(/-/g, " ")),
  ];
  const view: ItemVariationView = {
    ...(label ? { label } : {}),
    ...(param ? { param } : {}),
    ...(query ? { query } : {}),
    ...(staleWords.length > 0 ? { stale: staleWords } : {}),
  };
  return Object.keys(view).length > 0 ? view : undefined;
}

/**
 * "Split by variation" (65k): one row becomes one row per option of
 * `variation`, each picking its option and keeping everything else the
 * row had (its scale, label, note, other picks). A whole-day plan's `cook`
 * id names one row, so only the first keeps it (58e1: an id once).
 */
export function splitByVariation(
  item: GroupItem,
  variation: VariationView,
): GroupItem[] {
  if (item.recipe === undefined) return [item];
  /* 65k2: a typed batch name was the row's; each new row names itself. */
  const { label: _label, ...kept } = item.variation ?? {};
  void _label;
  return variation.options.map((option, index) => {
    const { cook, ...rest } = item;
    return {
      ...(index === 0 && cook !== undefined ? { ...rest, cook } : rest),
      variation: {
        ...kept,
        picks: { ...item.variation?.picks, [variation.key]: option.slug },
      },
    } as GroupItem;
  });
}

/** A row's picks as one form value: `key:slug,key:slug` (always qualified). */
export function formatItemPicks(picks: Picks | undefined): string {
  return Object.entries(picks ?? {})
    .map(([key, slug]) => `${key}:${slug}`)
    .join(",");
}

/** The form value back: `key:slug` parts; anything else is dropped. */
export function parseItemPicks(value: string | undefined): Picks {
  const out: Picks = {};
  for (const raw of (value ?? "").split(",")) {
    const part = raw.trim();
    const colon = part.indexOf(":");
    if (colon <= 0 || colon === part.length - 1) continue;
    out[part.slice(0, colon).trim()] = part.slice(colon + 1).trim();
  }
  return out;
}

/** 65k2: a row's fills as one form value (JSON); "" for none. */
export function formatItemFills(fills: Fills | undefined): string {
  const kept = Object.fromEntries(
    Object.entries(fills ?? {}).filter(([, value]) => cleanFillValue(value)),
  );
  return Object.keys(kept).length > 0 ? JSON.stringify(kept) : "";
}

/** The form value back: string values only, cleaned; anything else none. */
export function parseItemFills(value: string | undefined): Fills {
  if (!value?.trim()) return {};
  try {
    const parsed: unknown = JSON.parse(value);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return {};
    }
    const out: Fills = {};
    for (const [key, raw] of Object.entries(parsed)) {
      const clean = typeof raw === "string" ? cleanFillValue(raw) : "";
      if (key && clean) out[key] = clean;
    }
    return out;
  } catch {
    return {};
  }
}
