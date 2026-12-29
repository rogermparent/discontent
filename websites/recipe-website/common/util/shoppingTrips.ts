/**
 * Buy now, buy Thursday (`docs/shopping-trips.md`): a week's plan as two
 * trips, so Friday's fish isn't bought on Sunday.
 *
 * Two fields on an item say all of it: `day`, when its dish needs it (set
 * when a dated plan is added), and `buyOn`, the day somebody chose to buy it.
 * An item waits only while its `buyOn` is still ahead: that day the line is
 * back on the list by itself, and nothing has to be switched over.
 *
 * What is offered to wait is only what won't keep: fresh fish, soft herbs,
 * salad and berries (`keepsShort`). Anything not surely one of them is
 * bought now. A person can still move any line, either way.
 *
 * Pure, and safe in the browser: no clock is read, "today" is passed in.
 */
import {
  addDays,
  dayKey,
  daysBetween,
  formatDayShort,
  parseDayKey,
} from "./holidays";
import { fold } from "../components/SearchForm/queryLanguage";
import type { ShoppingLayer } from "./shoppingLayers";
import type { ShoppingMerge } from "./shoppingMerges";
import type { ShoppingItem } from "./shoppingTypes";
import { orParents, shoppingNameOf } from "./shoppingView";

// --- what won't keep -------------------------------------------------------------

const words = (text: string) => new Set(text.split(" "));

/** Singular, as `nameKey` writes them. */
const FISH = words(
  "fish salmon tuna cod haddock halibut tilapia trout snapper bass branzino " +
    "swordfish mackerel sole flounder monkfish mahi catfish shrimp prawn " +
    "scallop clam mussel oyster squid calamari crab crabmeat lobster",
);
/** The soft ones; rosemary, thyme and sage keep for a week or two. */
const HERBS = words(
  "herb cilantro parsley basil dill mint chive chervil tarragon",
);
const SALAD = words(
  "lettuce romaine arugula spinach watercress mesclun frisee microgreen salad",
);
const BERRIES = words("berry strawberry raspberry blackberry blueberry");

/** Words that may follow the thing and leave it the thing: "basil leaves". */
const CUTS = words(
  "leaf stem sprig bunch heart head fillet filet steak loin tail meat claw " +
    "ring frond green mix",
);
const GREENS =
  /\b(?:salad|mixed|baby|spring|tender) (?:greens?|leaf|mix)\b|\blittle gem\b/;

/** A line that says it keeps: out of the freezer, a tin, a jar or a packet. */
const KEEPS =
  /\b(?:frozen|dried|dry|freeze-dried|canned|cans?|tins?|tinned|jars?|jarred|bottled|pickled|smoked|cured|salted|candied|pouch(?:es)?|in (?:olive |sunflower )?oil|in water|dehydrated|powdered|ground|juniper|goji)\b/;

/** "salmon, patted dry", "spinach, washed and dried": said of fresh things. */
const DRIED_OFF =
  /\b(?:pat(?:ted)?|wash(?:ed)?|rinsed?|spun|spin|drain(?:ed)?)\b[^;(]*?\bdr(?:y|ied)\b/g;

/** A spoonful of a herb that doesn't say "fresh" or "chopped" is the jar on the rack. */
const SPOONFUL = /^\W*[\d\s./¼½¾⅓⅔⅛-]*(?:tsps?|teaspoons?)\b/;

/**
 * Is this line fresh fish, a soft herb, salad or berries? By its name's last
 * word (after a cut: "salmon fillets"), so fish sauce, mint extract and
 * strawberry jam are not; and never where the line says it keeps.
 */
export function keepsShort(text: string): boolean {
  const line = fold(text).replace(DRIED_OFF, "");
  if (KEEPS.test(line)) return false;
  const { key } = shoppingNameOf(text);
  if (key.startsWith("text:")) return false;
  if (GREENS.test(key)) return true;
  const name = key.replace(/@na$/, "").split(/[^\p{L}]+/u);
  while (name.length > 1 && CUTS.has(name[name.length - 1])) name.pop();
  const last = name[name.length - 1];
  if (HERBS.has(last))
    return /\b(?:fresh|chopped|minced|torn)/.test(line) || !SPOONFUL.test(line);
  return FISH.has(last) || SALAD.has(last) || BERRIES.has(last);
}

// --- the two trips ---------------------------------------------------------------

/** What on a list ties lines into one amount somebody set. */
export interface TripTies {
  layers?: readonly ShoppingLayer[];
  merges?: readonly ShoppingMerge[];
}

/**
 * Each item's group: the lines that can't be bought on two days. An `OR:`
 * line goes with the line above it, and lines whose total a person set ("2
 * bunches" for both dinners) stay one: that amount can't be split.
 */
function tiedIds(
  items: readonly ShoppingItem[],
  { layers = [], merges = [] }: TripTies,
): Map<string, Set<string>> {
  const groups = new Map<string, Set<string>>();
  const tie = (ids: readonly string[]) => {
    const whole = new Set(ids.flatMap((id) => [id, ...(groups.get(id) ?? [])]));
    for (const id of whole) groups.set(id, whole);
  };
  for (const [child, parent] of orParents(items)) tie([parent, child]);
  for (const layer of layers) {
    if (layer.on === false) continue;
    for (const op of layer.ops) {
      if (
        (op.op === "amount" && !op.unit) ||
        (op.op === "merge" && op.amount)
      ) {
        tie(op.ids);
      }
    }
  }
  for (const merge of merges) {
    if (merge.on !== false && merge.amount) tie(merge.amount.ids);
  }
  return groups;
}

export interface TripSplit {
  /** This trip's lines, and everything ticked. */
  now: ShoppingItem[];
  /** What waits for a later day. */
  later: ShoppingItem[];
  /** The next day anything waits for, `YYYY-MM-DD`. */
  day?: string;
}

/**
 * The list cut into this trip and what waits. A ticked line was bought,
 * whenever it was meant to be. `today` is unknown on the server's first
 * paint: a line with a day waits there, which is right until that day comes.
 */
export function splitTrips(
  items: readonly ShoppingItem[],
  today: string | null,
  ties: TripTies = {},
): TripSplit {
  const waits = new Set(
    items
      .filter(
        (item) =>
          !item.checked &&
          item.buyOn !== undefined &&
          (today === null || item.buyOn > today),
      )
      .map((item) => item.id),
  );
  if (waits.size === 0) return { now: [...items], later: [] };
  const present = new Set(items.map((item) => item.id));
  const alternatives = orParents(items);
  const groups = tiedIds(items, ties);
  for (const [id, group] of groups) {
    if (alternatives.has(id)) continue;
    const own = [...group].filter(
      (each) => present.has(each) && !alternatives.has(each),
    );
    if (own.some((each) => !waits.has(each))) waits.delete(id);
  }
  /* An "or …" line is wherever the line it belongs to is. */
  for (const [child, parent] of alternatives) {
    if (waits.has(parent)) waits.add(child);
    else waits.delete(child);
  }
  const later = items.filter((item) => waits.has(item.id));
  const days = later.flatMap((item) => (item.buyOn ? [item.buyOn] : [])).sort();
  return {
    now: items.filter((item) => !waits.has(item.id)),
    later,
    ...(days[0] ? { day: days[0] } : {}),
  };
}

/** One day a second trip could be, and the lines that would wait for it. */
export interface TripOption {
  day: string;
  ids: string[];
}

/** Sooner than this and it is all one trip: herbs and fish keep two days. */
const MIN_DAYS_AHEAD = 3;
/** A trip more than two weeks off is another list. */
const MAX_DAYS_AHEAD = 14;

/**
 * The lines that could wait for a trip on `day`: what won't keep and isn't
 * needed before then. Lines already waiting are left out.
 */
export function canWait(
  items: readonly ShoppingItem[],
  day: string,
  ties: TripTies = {},
): string[] {
  const free = (item: ShoppingItem) => !item.checked && !item.buyOn;
  const alternatives = orParents(items);
  const wanted = new Set(
    items
      .filter(
        (item) =>
          free(item) &&
          !alternatives.has(item.id) &&
          item.day !== undefined &&
          item.day >= day &&
          keepsShort(item.text),
      )
      .map((item) => item.id),
  );
  const present = new Set(items.map((item) => item.id));
  for (const [id, group] of tiedIds(items, ties)) {
    const own = [...group].filter(
      (each) => present.has(each) && !alternatives.has(each),
    );
    if (own.some((each) => !wanted.has(each))) wanted.delete(id);
  }
  for (const [child, parent] of alternatives) {
    if (wanted.has(parent)) wanted.add(child);
  }
  return items.filter((item) => wanted.has(item.id)).map((item) => item.id);
}

/**
 * The days a second trip could be, tomorrow on, each with what would wait.
 * None when nothing that won't keep is needed three days from now or later.
 */
export function tripOptions(
  items: readonly ShoppingItem[],
  today: string,
  ties: TripTies = {},
): TripOption[] {
  const from = parseDayKey(today);
  const options: TripOption[] = [];
  for (let n = 1; n <= MAX_DAYS_AHEAD; n++) {
    const day = dayKey(addDays(from, n));
    const ids = canWait(items, day, ties);
    if (ids.length === 0) break;
    options.push({ day, ids });
  }
  return options.length >= MIN_DAYS_AHEAD ? options : [];
}

/** The day to start from: the first at least three days off. */
export function suggestedTrip(options: readonly TripOption[]): string {
  return options[Math.min(MIN_DAYS_AHEAD, options.length) - 1].day;
}

const LONG_DAYS = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
];

/** "Thursday" within the week, "Thu 14 Jan" past it. */
export function tripDayName(day: string, today: string | null): string {
  const date = parseDayKey(day);
  const ahead = today === null ? 0 : daysBetween(parseDayKey(today), date);
  if (ahead >= 7) return formatDayShort(date);
  return LONG_DAYS[
    new Date(Date.UTC(date.year, date.month - 1, date.day)).getUTCDay()
  ];
}
