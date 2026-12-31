"use client";

/*
 * A step's prep groups in the form (`docs/prep-groups.md`): press "Name this
 * group" and type a name, a note, or both. The one group has all the step's
 * ingredients. "Add another group" starts an empty one, and a tap on an
 * ingredient moves it to the next group.
 */
import { useEffect, useId, useRef, type KeyboardEvent } from "react";
import { X } from "lucide-react";
import { Button } from "@discontent/component-library/components/Button";
import { Input } from "@discontent/component-library/components/ui/input";
import type { PrepGroup } from "../../../controller/types";
import {
  cleanPrep,
  PREP_GROUPS_MAX,
  PREP_NAME_MAX,
  PREP_NOTE_MAX,
  shareLines,
} from "../../../util/prepGroups";
import { vesselsIn } from "../../../util/vessels";

/** Names to pick from as well as the recipe's own. */
const COMMON_NAMES = ["Dry mix", "Wet mix", "Spices", "Sauce", "Topping"];

/** A new group: its note is the vessel the step names, when it names one. */
export function newPrep(text: string): PrepGroup[] {
  const vessels = vesselsIn(text);
  return [{ name: "", note: vessels.length === 1 ? vessels[0] : "" }];
}

/**
 * `groups` with `line` moved to the next one, after the last to the first.
 * The first names no lines, so it keeps what the others don't have.
 */
export function moveToNext(
  groups: readonly PrepGroup[],
  shared: readonly (readonly number[])[],
  line: number,
  nameOf: (line: number) => string,
): PrepGroup[] {
  const from = shared.findIndex((lines) => lines.includes(line));
  const to = (from + 1) % groups.length;
  return groups.map(({ uses: _uses, ...group }, g) => {
    void _uses;
    if (g === 0) return group;
    const lines = shared[g].filter((one) => one !== line);
    return {
      ...group,
      uses: (g === to ? [...lines, line] : lines).map(nameOf),
    };
  });
}

/** `groups` without one; the first left has the lines nobody names. */
export function withoutGroup(
  groups: readonly PrepGroup[],
  index: number,
): PrepGroup[] | undefined {
  const left = groups.filter((_, g) => g !== index);
  if (left.length === 0) return undefined;
  if (left.some(({ uses }) => !uses)) return left;
  return left.map(({ uses, ...group }, g) =>
    g === 0 || !uses ? group : { ...group, uses },
  );
}

/** `groups` naming none of the lines a step no longer uses. */
export function prunePrep(
  groups: PrepGroup[] | undefined,
  used: (name: string) => boolean,
): PrepGroup[] | undefined {
  return groups?.map((group) =>
    group.uses ? { ...group, uses: group.uses.filter(used) } : group,
  );
}

export function PrepEditor({
  namePrefix,
  number,
  text,
  lines,
  labels,
  names,
  notes,
  nameOf,
  linesOf,
  value,
  onChange,
}: {
  /** The step's field name. */
  namePrefix: string;
  /** The step's number, in reading order. */
  number: number | undefined;
  text: string;
  /** The lines the step uses. */
  lines: readonly number[];
  /** Each ingredient line's chip label. */
  labels: readonly string[];
  /** What the recipe's other groups are called, and say. */
  names: readonly string[];
  notes: readonly string[];
  /** The name a line is stored by, and the lines stored names mean. */
  nameOf: (line: number) => string;
  linesOf: (names: string[]) => number[];
  value: PrepGroup[];
  onChange: (prep: PrepGroup[] | undefined) => void;
}) {
  const id = useId();
  const step = number === undefined ? "this step" : `step ${number}`;
  const shared = shareLines(value, lines, linesOf);
  const stored = cleanPrep(value);

  /* A new group's name takes the focus; after a removal, the last one's. */
  const container = useRef<HTMLDivElement>(null);
  const focusName = useRef<number | undefined>(undefined);
  useEffect(() => {
    const target = focusName.current;
    if (target === undefined) return;
    focusName.current = undefined;
    const inputs =
      container.current?.querySelectorAll<HTMLElement>("[data-prep-name]");
    inputs?.[Math.min(target, inputs.length - 1)]?.focus();
  });

  const set = (index: number, change: Partial<PrepGroup>) =>
    onChange(
      value.map((group, g) => (g === index ? { ...group, ...change } : group)),
    );
  /* Enter goes on rather than saving the recipe. */
  const onEnter = (event: KeyboardEvent<HTMLInputElement>, index: number) => {
    if (event.key !== "Enter") return;
    event.preventDefault();
    const note = document.getElementById(`${id}-${index}-note`);
    if (event.currentTarget === note) note.blur();
    else note?.focus();
  };
  const chips = (own: readonly number[]) => (
    <ul role="list" className="flex flex-wrap gap-1.5">
      {own.map((line) => {
        const from = shared.groups.findIndex((one) => one.includes(line));
        const to = (from + 1) % value.length;
        const called = value[to].name?.trim() || `group ${to + 1}`;
        return (
          <li key={line}>
            <button
              type="button"
              data-testid="prep-chip"
              aria-label={`Move ${labels[line]} to ${called}`}
              title={`Move to ${called}`}
              className="inline-flex min-h-7 items-center rounded-sm border border-border px-2 font-mono text-xs text-muted-foreground outline-none hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring max-sm:min-h-10"
              onClick={() =>
                onChange(moveToNext(value, shared.groups, line, nameOf))
              }
            >
              {labels[line]}
            </button>
          </li>
        );
      })}
    </ul>
  );

  return (
    <div
      ref={container}
      role="group"
      aria-label={`Prep groups of ${step}`}
      data-testid="prep-editor"
      className="flex flex-col gap-2"
    >
      <datalist id={`${id}-names`}>
        {[...new Set([...names, ...COMMON_NAMES])].map((name) => (
          <option key={name} value={name} />
        ))}
      </datalist>
      <datalist id={`${id}-notes`}>
        {[...new Set([...vesselsIn(text), ...notes])].map((note) => (
          <option key={note} value={note} />
        ))}
      </datalist>
      {value.map((group, g) => {
        const which = value.length > 1 ? `group ${g + 1} of ${step}` : step;
        return (
          <div
            key={g}
            data-testid="prep-editor-group"
            className="flex flex-col gap-2 rounded-md border border-border p-2"
          >
            <div className="flex flex-row items-start gap-2">
              <div className="grid min-w-0 flex-1 gap-2 sm:grid-cols-2">
                <Input
                  data-prep-name
                  aria-label={`Group name, ${which}`}
                  placeholder="Group name: Dry mix"
                  list={`${id}-names`}
                  maxLength={PREP_NAME_MAX}
                  enterKeyHint="next"
                  className="max-sm:h-11"
                  value={group.name ?? ""}
                  onChange={(event) => set(g, { name: event.target.value })}
                  onKeyDown={(event) => onEnter(event, g)}
                />
                <Input
                  id={`${id}-${g}-note`}
                  aria-label={`What it goes into, or a note, ${which}`}
                  placeholder="Goes into: large bowl"
                  list={`${id}-notes`}
                  maxLength={PREP_NOTE_MAX}
                  enterKeyHint="done"
                  className="max-sm:h-11"
                  value={group.note ?? ""}
                  onChange={(event) => set(g, { note: event.target.value })}
                  onKeyDown={(event) => onEnter(event, g)}
                />
              </div>
              <button
                type="button"
                aria-label={
                  value.length > 1
                    ? `Remove group ${g + 1} from ${step}`
                    : `Remove the group from ${step}`
                }
                className="inline-flex size-9 shrink-0 items-center justify-center rounded-md text-muted-foreground outline-none hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring max-sm:size-11"
                onClick={() => {
                  focusName.current = g;
                  onChange(withoutGroup(value, g));
                }}
              >
                <X className="size-4" aria-hidden />
              </button>
            </div>
            {value.length > 1 &&
              (shared.groups[g].length > 0 ? (
                chips(shared.groups[g])
              ) : (
                <p className="text-xs text-muted-foreground">
                  Empty. Tap an ingredient to move it here.
                </p>
              ))}
          </div>
        );
      })}
      {value.length > 1 && shared.over.length > 0 && (
        <div className="flex flex-col gap-1">
          <p className="text-xs text-muted-foreground">In no group:</p>
          {chips(shared.over)}
        </div>
      )}
      {lines.length > value.length && value.length < PREP_GROUPS_MAX && (
        <Button
          variant="ghost"
          size="sm"
          className="h-7 self-start px-2 text-xs max-sm:h-10"
          aria-label={`Add another group to ${step}`}
          onClick={() => {
            focusName.current = value.length;
            onChange([...value, { name: "", note: "", uses: [] }]);
          }}
        >
          Add another group
        </Button>
      )}
      {stored && (
        <input
          type="hidden"
          name={`${namePrefix}.prep`}
          value={JSON.stringify(stored)}
        />
      )}
    </div>
  );
}
