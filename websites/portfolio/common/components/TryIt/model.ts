import {
  keepOrProposeSlug,
  proposeSlug,
} from "@discontent/cms/util/proposeSlug";
import { nextFormerSlugs } from "@discontent/cms/content/formerSlugs";
import {
  KIND_CONFIGS,
  KINDS,
  OTHER_RECIPES,
  splitLines,
  splitWords,
  type Kind,
  type Sample,
  type Values,
} from "./kinds";

/*
 * Saving, history and "what did that touch", as plain functions.
 *
 * Nothing here reaches a server or a repository: it is a model of a save, small
 * enough to read. The parts a visitor could be misled by are the engine's own.
 * An address is proposed and kept by `keepOrProposeSlug`, and the addresses an
 * item was moved away from are `nextFormerSlugs`, so the demonstration cannot
 * promise a rule the real editor does not follow.
 */

/** One save, as a commit would hold it. */
export interface Save {
  message: string;
  slug: string;
  formerSlugs?: string[];
  values: Values;
}

export interface TryState {
  kind: Kind;
  /** What the form holds, saved or not. `slug` is among the values. */
  drafts: Record<Kind, Values>;
  /** Oldest first, never empty. */
  saves: Record<Kind, Save[]>;
}

export type Samples = Record<Kind, Sample>;

/** Enough to scroll through; a visitor who saves fifty times keeps the last. */
const MAX_SAVES = 30;

/** Longest a stored field may be: the page has to survive a pasted novel. */
const MAX_FIELD_LENGTH = 4000;

export function initialState(samples: Samples): TryState {
  const saves = {} as TryState["saves"];
  const drafts = {} as TryState["drafts"];
  for (const kind of KINDS) {
    const { label } = KIND_CONFIGS[kind];
    saves[kind] = samples[kind].map(({ slug, values }, index) => ({
      message: `${index === 0 ? "Add new" : "Update"} ${label}: ${slug}`,
      slug,
      values,
    }));
    drafts[kind] = toDraft(lastOf(saves[kind]));
  }
  return { kind: "recipe", drafts, saves };
}

export function lastOf(saves: Save[]): Save {
  return saves[saves.length - 1];
}

function toDraft({ slug, values }: Save): Values {
  return { ...values, slug };
}

const same = (a: unknown, b: unknown) =>
  JSON.stringify(a) === JSON.stringify(b);

/** The address the draft would be saved under. */
export function draftSlug(state: TryState, kind: Kind): string {
  const current = lastOf(state.saves[kind]).slug;
  return keepOrProposeSlug(state.drafts[kind].slug, current) || current;
}

/**
 * The draft as it would be saved: stray spaces, blank lines and repeated tags
 * gone, and a nameless item keeping its old name, as a required field would
 * insist. Every page that lists it has to call it something.
 */
export function draftValues(state: TryState, kind: Kind): Values {
  const last = lastOf(state.saves[kind]).values;
  const draft = state.drafts[kind];
  const values = Object.fromEntries(
    KIND_CONFIGS[kind].fields.map(({ name, type }) => [
      name,
      type === "lines"
        ? splitLines(draft[name]).join("\n")
        : type === "words"
          ? splitWords(draft[name]).join(", ")
          : (draft[name] ?? "").trim(),
    ]),
  );
  return { ...values, name: values.name || last.name };
}

/** Whether saving would change anything: the file, or its address. */
export function isDirty(state: TryState, kind: Kind): boolean {
  const { toRecord } = KIND_CONFIGS[kind];
  const last = lastOf(state.saves[kind]);
  return (
    draftSlug(state, kind) !== last.slug ||
    !same(toRecord(draftValues(state, kind)), toRecord(last.values))
  );
}

export function edit(
  state: TryState,
  kind: Kind,
  field: string,
  value: string,
): TryState {
  return {
    ...state,
    drafts: {
      ...state.drafts,
      [kind]: {
        ...state.drafts[kind],
        [field]: value.slice(0, MAX_FIELD_LENGTH),
      },
    },
  };
}

function commit(state: TryState, kind: Kind, next: Save): TryState {
  const saves = [...state.saves[kind], next].slice(-MAX_SAVES);
  return {
    ...state,
    saves: { ...state.saves, [kind]: saves },
    drafts: { ...state.drafts, [kind]: toDraft(next) },
  };
}

/** Save the draft. The state itself when there is nothing to save. */
export function save(state: TryState, kind: Kind): TryState {
  if (!isDirty(state, kind)) return state;
  const last = lastOf(state.saves[kind]);
  const slug = draftSlug(state, kind);
  return commit(state, kind, {
    message: `Update ${KIND_CONFIGS[kind].label}: ${slug}`,
    slug,
    formerSlugs:
      slug === last.slug || !KIND_CONFIGS[kind].keepsOldAddress
        ? last.formerSlugs
        : nextFormerSlugs(last.formerSlugs, { from: last.slug, to: slug }),
    values: draftValues(state, kind),
  });
}

/** Whether an earlier save differs from what is there now. */
export function canPutBack(state: TryState, kind: Kind, index: number) {
  const { toRecord } = KIND_CONFIGS[kind];
  const saves = state.saves[kind];
  return (
    index < saves.length - 1 &&
    !same(toRecord(saves[index].values), toRecord(lastOf(saves).values))
  );
}

/**
 * Put an earlier save's contents back, as a new save: history only grows. The
 * address stays where it is, so nothing that links to it has to move again.
 */
export function putBack(state: TryState, kind: Kind, index: number): TryState {
  if (!canPutBack(state, kind, index)) return state;
  const last = lastOf(state.saves[kind]);
  return commit(state, kind, {
    ...last,
    message: `Restore ${KIND_CONFIGS[kind].label}: ${last.slug}`,
    values: state.saves[kind][index].values,
  });
}

/** One place a save reached, and what happened there. */
export interface Touched {
  what: string;
  how: string;
}

/**
 * Everything the newest save reached, by comparing it with the one before.
 *
 * The rules are the engine's: a page is touched when something it shows
 * changed. A changed yield is on the recipe's own page and nowhere else; a
 * changed name is on every list that prints it.
 */
export function touchedBy(kind: Kind, before: Save, after: Save): Touched[] {
  const config = KIND_CONFIGS[kind];
  const renamed = before.values.name !== after.values.name;
  const moved = before.slug !== after.slug;
  const changed = (...fields: string[]) =>
    fields.some((field) => before.values[field] !== after.values[field]);
  const touched: Touched[] = [];

  touched.push({
    what: "Its own page",
    how: moved
      ? `Lives at ${config.route}/${after.slug} from now on.`
      : renamed
        ? "Shows the new name."
        : "Shows the change.",
  });
  if (moved && config.keepsOldAddress) {
    touched.push({
      what: "Its old address",
      how: `${config.route}/${before.slug} sends readers to the new one, so shared links still work.`,
    });
  }

  if (kind === "resume") {
    if (renamed || moved || changed("job", "company")) {
      touched.push({
        what: "The list of résumés",
        how: "Shows it as it is now.",
      });
    }
    return touched;
  }

  if (kind === "recipe" && (renamed || moved)) {
    touched.push({
      what: "The Christmas cookie plan",
      how: moved
        ? "Follows the recipe to its new address, in the same save."
        : "Shows the new name.",
    });
  }

  const oldTags = splitWords(before.values.tags);
  const newTags = splitWords(after.values.tags);
  // "Christmas" and "christmas" are one tag page.
  const key = proposeSlug;
  const had = new Set(oldTags.map(key));
  const has = new Set(newTags.map(key));
  for (const tag of newTags) {
    if (!had.has(key(tag))) {
      touched.push({ what: `The “${tag}” tag`, how: "Lists it from now on." });
    }
  }
  for (const tag of oldTags) {
    if (!has.has(key(tag))) {
      touched.push({ what: `The “${tag}” tag`, how: "No longer lists it." });
    }
  }
  const rowChanged =
    renamed || moved || (kind === "project" && changed("summary"));
  if (rowChanged && newTags.some((tag) => had.has(key(tag)))) {
    touched.push({
      what: "Its other tag pages",
      how: "Show it as it is now.",
    });
  }

  if (kind === "project") {
    if (rowChanged || changed("role", "tags")) {
      touched.push({
        what: "The list of work",
        how: "Shows it as it is now, and finds it by the new words.",
      });
    }
    return touched;
  }

  if (renamed || moved) {
    touched.push({ what: "The recipe list", how: "Shows it as it is now." });
  }
  if (renamed || changed("ingredients", "tags")) {
    touched.push({ what: "Search", how: "Finds it by the new words." });
  }
  return touched;
}

/** What stayed as it was, said for each kind. */
export function untouched(kind: Kind): string {
  return kind === "recipe"
    ? `The other ${OTHER_RECIPES.length} recipes in this sample book weren’t rebuilt: ${OTHER_RECIPES.join(", ")}.`
    : "Everything else on the site stayed as it was.";
}

export interface DiffLine {
  type: "same" | "removed" | "added";
  text: string;
}

/**
 * A record as the lines of its file. One item to a line, with an ingredient's
 * object kept on one: `JSON.stringify` alone gives each its own three.
 */
export function fileLines(record: Record<string, unknown>): string[] {
  return JSON.stringify(record, null, 2)
    .replace(/\{\n\s+("ingredient": .*)\n\s+\}/g, "{ $1 }")
    .split("\n");
}

/** Line by line, by longest common subsequence. The files are tiny. */
export function diffLines(before: string[], after: string[]): DiffLine[] {
  const rows = before.length;
  const columns = after.length;
  const common = Array.from({ length: rows + 1 }, () =>
    new Array<number>(columns + 1).fill(0),
  );
  for (let i = rows - 1; i >= 0; i--) {
    for (let j = columns - 1; j >= 0; j--) {
      common[i][j] =
        before[i] === after[j]
          ? common[i + 1][j + 1] + 1
          : Math.max(common[i + 1][j], common[i][j + 1]);
    }
  }
  const lines: DiffLine[] = [];
  let i = 0;
  let j = 0;
  while (i < rows || j < columns) {
    if (i < rows && j < columns && before[i] === after[j]) {
      lines.push({ type: "same", text: before[i] });
      i++;
      j++;
    } else if (
      i < rows &&
      (j === columns || common[i + 1][j] >= common[i][j + 1])
    ) {
      lines.push({ type: "removed", text: before[i++] });
    } else {
      lines.push({ type: "added", text: after[j++] });
    }
  }
  return lines;
}

/**
 * The stored state, or `null` for anything that is not one: another build's
 * samples, a hand-edited value, or nothing at all.
 */
export function parseState(raw: string, initial: TryState): TryState | null {
  if (!raw) return null;
  try {
    const stored = JSON.parse(raw) as TryState;
    if (!KINDS.includes(stored.kind)) return null;
    for (const kind of KINDS) {
      const saves = stored.saves[kind];
      if (!Array.isArray(saves) || saves.length === 0) return null;
      const valid = [
        ...saves.map((one) => one.values),
        stored.drafts[kind],
      ].every(
        (values) =>
          values !== null &&
          typeof values === "object" &&
          Object.values(values).every((value) => typeof value === "string"),
      );
      if (!valid) return null;
      if (
        !saves.every(
          (one) =>
            typeof one.slug === "string" && typeof one.message === "string",
        )
      ) {
        return null;
      }
      // The site was built again with other samples: start from those.
      if (
        saves.length < MAX_SAVES &&
        !same(saves.slice(0, initial.saves[kind].length), initial.saves[kind])
      ) {
        return null;
      }
    }
    return stored;
  } catch {
    return null;
  }
}
