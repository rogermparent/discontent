"use client";

import Link from "next/link";
import { Fragment, useId, useMemo, useState, type ReactNode } from "react";
import { Button } from "@discontent/component-library/components/ui/button";
import { Checkbox } from "@discontent/component-library/components/ui/checkbox";
import { cn } from "@discontent/component-library/lib/utils";
import {
  compareSheet,
  distances,
  mostUsual,
  nearlyTheSame,
  oddOneOut,
  setsApart,
  type ComparedField,
  type Difference,
} from "@discontent/cms/compare/sheet";
import { listWords } from "@discontent/cms/compare/words";
import { RecipeFinder } from "recipe-website-common/components/ComparePage/RecipeFinder";
import {
  COMPARE_MAX,
  compareHref,
} from "recipe-website-common/util/compareRecipes";
import {
  SIZE_NAMES,
  differenceWords,
  lineAnchor,
  linePlace,
  setSheet,
  setSizeNote,
  setSizes,
  usualWords,
  type SetSide,
} from "recipe-website-common/util/compareSet";
import {
  COMPARE_SET_MAX,
  COMPARE_SET_MIN,
  compareSetHref,
} from "recipe-website-common/util/compareSetLink";
import type {
  CompareClaim,
  CompareOutcome,
  CompareResult,
} from "recipe-editor/controller/agent/intents/compare";
import { CardHeading } from "./RunParts";

/** Starting a comparison of the recipes ticked, from a card or the ask. */
export interface CompareStart {
  start: (subject: string, slugs: readonly string[]) => void;
  starting: boolean;
  error?: string;
}

const upper = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

const linkClass =
  "underline decoration-from-font underline-offset-4 hover:text-primary focus-visible:rounded-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring";

// --- the set -----------------------------------------------------------------

export interface SetItem {
  slug: string;
  name: string;
  /** Why it is here. */
  why?: string;
  ticked: boolean;
}

/**
 * The set to compare: a tick each, why each is there, and any other recipe
 * added by name. Used on a run that found one, and on the ask for recipes
 * picked by hand. Nothing is compared until its button is pressed.
 */
export function CompareSet({
  subject,
  items,
  compare,
}: {
  subject: string;
  items: readonly SetItem[];
  compare: CompareStart;
}) {
  const id = useId();
  const [added, setAdded] = useState<SetItem[]>([]);
  const [ticks, setTicks] = useState<Readonly<Record<string, boolean>>>({});
  const [adding, setAdding] = useState(items.length === 0);
  const [said, setSaid] = useState("");
  const all = [
    ...items,
    ...added.filter(({ slug }) => !items.some((each) => each.slug === slug)),
  ];
  const on = ({ slug, ticked }: SetItem) => ticks[slug] ?? ticked;
  const picked = all.filter(on);
  const tooFew = picked.length < COMPARE_SET_MIN;
  const tooMany = picked.length > COMPARE_SET_MAX;
  return (
    <div className="flex min-w-0 flex-col gap-4" data-testid="compare-set">
      {all.length > 0 && (
        <ul
          aria-label="Recipes to compare"
          className="divide-y divide-border border-y border-border"
        >
          {all.map((item) => (
            <li key={item.slug} data-slug={item.slug} className="flex min-w-0">
              <label className="flex min-h-11 min-w-0 flex-1 cursor-pointer items-start gap-3 py-3 pl-1">
                <Checkbox
                  checked={on(item)}
                  onCheckedChange={(value) =>
                    setTicks((now) => ({ ...now, [item.slug]: value === true }))
                  }
                  aria-label={item.name}
                  {...(item.why
                    ? { "aria-describedby": `${id}-${item.slug}` }
                    : {})}
                  className="mt-0.5 size-5"
                />
                <span className="flex min-w-0 flex-col">
                  <span className="font-semibold [overflow-wrap:anywhere]">
                    {item.name}
                  </span>
                  {item.why && (
                    <span
                      id={`${id}-${item.slug}`}
                      data-testid="compare-why"
                      className="text-sm [overflow-wrap:anywhere] text-muted-foreground"
                    >
                      {item.why}
                    </span>
                  )}
                </span>
              </label>
              <Link
                href={`/recipe/${item.slug}`}
                aria-label={`Open ${item.name}`}
                className={cn(
                  linkClass,
                  "inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center self-start px-2 text-sm",
                )}
              >
                Open
              </Link>
            </li>
          ))}
        </ul>
      )}
      {adding ? (
        <RecipeFinder
          chosen={all.map(({ slug }) => slug)}
          {...(all[0] ? { like: all[0].name } : {})}
          busy={compare.starting}
          onAdd={(slug, name) => {
            setAdded((now) => [
              ...now,
              { slug, name, why: "You added it.", ticked: true },
            ]);
            setSaid(`${name} added.`);
          }}
        />
      ) : (
        <Button
          type="button"
          variant="outline"
          className="min-h-11 self-start"
          onClick={() => setAdding(true)}
        >
          Add another recipe
        </Button>
      )}
      <p role="status" className="sr-only">
        {said}
      </p>
      <div className="flex flex-col gap-2">
        <Button
          type="button"
          className="min-h-11 w-full sm:w-auto sm:self-start"
          disabled={compare.starting || tooFew || tooMany}
          onClick={() =>
            compare.start(
              subject,
              picked.map(({ slug }) => slug),
            )
          }
        >
          {compare.starting
            ? "Starting…"
            : tooFew
              ? "Compare these"
              : `Compare these ${picked.length}`}
        </Button>
        <p className="text-sm text-muted-foreground">
          {tooMany
            ? `${COMPARE_SET_MAX} is the most at once. Untick ${picked.length - COMPARE_SET_MAX}.`
            : tooFew
              ? "Pick two or more."
              : "Nothing in your recipes changes."}
        </p>
        {compare.error && (
          <p
            role="alert"
            className="border-l-2 border-destructive pl-2 text-sm"
          >
            {compare.error}
          </p>
        )}
      </div>
    </div>
  );
}

function FoundSet({
  outcome,
  compare,
}: {
  outcome: CompareOutcome;
  compare?: CompareStart;
}) {
  const found = outcome.found ?? [];
  const sure = found.filter(({ ticked }) => ticked).length;
  const maybe = found.length - sure;
  return (
    <div className="flex min-w-0 flex-col gap-3" data-testid="compare-found">
      <CardHeading className="font-display text-lg leading-snug font-semibold [overflow-wrap:anywhere]">
        {outcome.subject
          ? `Compare ${outcome.subject}`
          : "Pick what to compare"}
      </CardHeading>
      <p className="text-sm text-muted-foreground">
        {found.length === 0
          ? outcome.subject
            ? "None of your recipes looks like it. Add the ones you mean."
            : "Add the recipes you mean."
          : `I found ${sure}${maybe > 0 ? `, and ${maybe} that might be` : ""}. Untick any that don't belong.`}
        {outcome.otherNames && outcome.otherNames.length > 0 && (
          <> I also looked for {listWords(outcome.otherNames)}.</>
        )}
      </p>
      {compare ? (
        <CompareSet subject={outcome.subject} items={found} compare={compare} />
      ) : (
        <ul className="divide-y divide-border border-y border-border">
          {found.map(({ slug, name, why }) => (
            <li key={slug} className="py-2">
              <Link href={`/recipe/${slug}`} className={linkClass}>
                {name}
              </Link>
              <p className="text-sm text-muted-foreground">{why}</p>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

// --- the comparison ----------------------------------------------------------

const markClass =
  "rounded-sm bg-accent px-1.5 py-0.5 font-semibold text-accent-foreground shadow-[inset_0_-2px_0_var(--primary)] [box-decoration-break:clone]";

function Heading({ children }: { children: ReactNode }) {
  return (
    <CardHeading className="pt-2 font-display text-lg leading-snug font-semibold">
      {children}
    </CardHeading>
  );
}

const lineHref = (slug: string, line: string) =>
  `/recipe/${slug}#${lineAnchor(line)}`;

/** The lines a sentence rests on, quoted, each with the way to it. */
function Quotes({
  lines,
  sides,
  named,
}: {
  lines: CompareClaim["lines"];
  sides: ReadonlyMap<string, SetSide>;
  /** Whose line it is, where the sentence is about several. */
  named?: boolean;
}) {
  const quoted = lines.flatMap(({ slug, line }) => {
    const side = sides.get(slug);
    const text = side?.lines.find(({ id }) => id === line)?.text;
    return side && text ? [{ slug, line, text, name: side.name }] : [];
  });
  if (quoted.length === 0) return null;
  return (
    <ul className="mt-1.5 flex flex-col gap-1">
      {quoted.map(({ slug, line, text, name }) => (
        <li
          key={`${slug}:${line}`}
          className="border-l-2 border-primary pl-2.5 text-sm [overflow-wrap:anywhere] text-muted-foreground"
        >
          <q>{text}</q>{" "}
          <Link
            href={lineHref(slug, line)}
            className={cn(linkClass, "whitespace-nowrap text-foreground")}
            aria-label={`${upper(linePlace(line))} of ${name}`}
          >
            {linePlace(line)}
          </Link>
          {named && <> of {name}</>}
        </li>
      ))}
    </ul>
  );
}

function Claims({
  claims,
  sides,
  named,
}: {
  claims: readonly CompareClaim[];
  sides: ReadonlyMap<string, SetSide>;
  named?: boolean;
}) {
  return claims.map((claim) => (
    <div key={claim.text} data-testid="compare-claim">
      <p className="[overflow-wrap:anywhere]">{claim.text}</p>
      <Quotes lines={claim.lines} sides={sides} {...(named ? { named } : {})} />
    </div>
  ));
}

/** The differences shown before "and N more". */
const DIFFERENCES_SHOWN = 4;

function Differences({
  slug,
  name,
  differences,
}: {
  slug: string;
  name: string;
  differences: readonly Difference[];
}) {
  const [all, setAll] = useState(false);
  if (differences.length === 0) {
    return (
      <p className="text-sm text-muted-foreground">
        Nothing sets it apart: it&apos;s as most of them are.
      </p>
    );
  }
  const shown = all ? differences : differences.slice(0, DIFFERENCES_SHOWN);
  return (
    <ul
      aria-label={`What sets ${name} apart`}
      className="flex flex-wrap items-center gap-x-2 gap-y-1"
    >
      {shown.map((difference) => {
        const words = (
          <mark className={markClass}>{differenceWords(difference)}</mark>
        );
        const line = difference.cell?.lines[0];
        return (
          <li
            key={difference.field.key}
            data-testid="compare-difference"
            className="min-w-0 py-0.5 [overflow-wrap:anywhere]"
          >
            {line ? (
              <Link
                href={lineHref(slug, line)}
                className="focus-visible:rounded-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
              >
                {words}
              </Link>
            ) : (
              words
            )}
          </li>
        );
      })}
      {differences.length > DIFFERENCES_SHOWN && (
        <li>
          <button
            type="button"
            aria-expanded={all}
            onClick={() => setAll(!all)}
            className={cn(linkClass, "min-h-11 cursor-pointer px-1 text-sm")}
          >
            {all
              ? "Show fewer"
              : `and ${differences.length - DIFFERENCES_SHOWN} more`}
            <span className="sr-only"> for {name}</span>
          </button>
        </li>
      )}
    </ul>
  );
}

/** What a step does: who does it, or, where most do, who doesn't. */
function DoesRow({
  field,
  sides,
}: {
  field: ComparedField;
  sides: readonly SetSide[];
}) {
  const without = field.have * 2 > sides.length;
  const named = sides.flatMap((side, index) =>
    (field.cells[index] === null) === without
      ? [{ side, line: field.cells[index]?.lines[0] }]
      : [],
  );
  return (
    <li
      data-testid="compare-field"
      data-field={field.key}
      className="flex min-w-0 flex-col gap-0.5 py-2.5"
    >
      <p className="font-semibold [overflow-wrap:anywhere]">{field.label}</p>
      <p className="text-sm [overflow-wrap:anywhere] text-muted-foreground">
        {named.length === 0 ? "All of them" : without ? "All but " : null}
        {named.map(({ side, line }, at) => (
          <Fragment key={side.slug}>
            {at > 0 && ", "}
            {line ? (
              <Link
                href={lineHref(side.slug, line)}
                className={cn(linkClass, "text-foreground")}
              >
                {side.name}
              </Link>
            ) : (
              <span className="text-foreground">{side.name}</span>
            )}
          </Fragment>
        ))}
      </p>
    </li>
  );
}

/** What one of them alone has, in two lines. */
function OnlyRow({
  field,
  sides,
}: {
  field: ComparedField;
  sides: readonly SetSide[];
}) {
  const at = field.cells.findIndex(Boolean);
  const cell = field.cells[at]!;
  const line = cell.lines[0];
  const text = <mark className={markClass}>{cell.text}</mark>;
  return (
    <li
      data-testid="compare-field"
      data-field={field.key}
      className="flex min-w-0 items-center justify-between gap-x-3 py-2.5"
    >
      <span className="min-w-0 [overflow-wrap:anywhere]">
        <span className="block font-semibold first-letter:uppercase">
          {field.label}
        </span>
        <span className="block text-sm text-muted-foreground">
          Only {sides[at].name}
        </span>
      </span>
      <span className="text-right [overflow-wrap:anywhere]">
        {line ? (
          <Link href={lineHref(sides[at].slug, line)}>{text}</Link>
        ) : (
          text
        )}
      </span>
    </li>
  );
}

/** One field: what is usual, then who differs, and everyone when asked. */
function FieldRow({
  field,
  sides,
}: {
  field: ComparedField;
  sides: readonly SetSide[];
}) {
  const [all, setAll] = useState(false);
  const total = sides.length;
  const { have, usual, kind } = field;
  const nobody = field.empty === "unsaid" ? "doesn't say" : "none";
  const marked = sides.filter((_, index) => field.marks[index]).length;
  /* Two have no usual, and a note is never marked: say them all. */
  const everyone = all || total === 2 || kind === "note" || marked === total;
  const about =
    have === total
      ? usual
        ? `Usually ${usual.text}`
        : undefined
      : have === 1
        ? field.empty === "unsaid"
          ? "Only 1 says"
          : "Only 1 has it"
        : `${have} of ${total} ${field.empty === "unsaid" ? "say" : "have it"}${usual ? `, usually ${usual.text}` : ""}`;
  const rows = sides
    .map((side, index) => ({
      side,
      cell: field.cells[index],
      mark: field.marks[index],
    }))
    .filter(({ mark }) => everyone || mark);
  const rest = total - rows.length;
  return (
    <li
      data-testid="compare-field"
      data-field={field.key}
      className="flex min-w-0 flex-col gap-0.5 py-3"
    >
      <p className="font-semibold [overflow-wrap:anywhere] first-letter:uppercase">
        {field.label}
      </p>
      {total > 2 && about && (
        <p className="text-sm text-muted-foreground">{about}</p>
      )}
      <ul>
        {rows.map(({ side, cell, mark }) => {
          const text = cell
            ? mark?.kind === "unsaid"
              ? mark.words
              : `${cell.text}${mark && mark.kind !== "other" && mark.kind !== "only" && mark.kind !== "few" && mark.words !== cell.text ? ` · ${mark.words}` : ""}`
            : nobody;
          const line = cell?.lines[0];
          const shown = (
            <span
              className={cn(mark ? markClass : "text-foreground", "inline")}
            >
              {text}
            </span>
          );
          return (
            <li
              key={side.slug}
              className="flex min-h-8 flex-wrap items-baseline justify-between gap-x-3 py-0.5"
            >
              <span className="min-w-0 [overflow-wrap:anywhere] text-sm">
                {side.name}
              </span>
              <span className="ml-auto text-right [overflow-wrap:anywhere]">
                {line ? (
                  <Link
                    href={lineHref(side.slug, line)}
                    className="focus-visible:rounded-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                  >
                    {shown}
                  </Link>
                ) : (
                  shown
                )}
                {cell?.name && (
                  <span className="block text-sm text-muted-foreground">
                    {cell.name}
                  </span>
                )}
              </span>
            </li>
          );
        })}
      </ul>
      {(rest > 0 || all) && (
        <p className="text-sm text-muted-foreground">
          {rest > 0 &&
            (field.empty === "none" && have <= total / 2
              ? "The rest have none. "
              : `The other ${rest === 1 ? "one is" : `${rest} are`} close. `)}
          <button
            type="button"
            aria-expanded={all}
            onClick={() => setAll(!all)}
            className={cn(linkClass, "min-h-11 cursor-pointer text-foreground")}
          >
            {all ? "Show only what differs" : `Show all ${total}`}
            <span className="sr-only">: {field.label}</span>
          </button>
        </p>
      )}
    </li>
  );
}

/** Every field, at a size the reader picks: arithmetic, in the browser. */
function Amounts({ sides }: { sides: readonly SetSide[] }) {
  const sizes = useMemo(() => setSizes(sides), [sides]);
  const [size, setSize] = useState(sizes[0]);
  const [onlyDiffering, setOnlyDiffering] = useState(true);
  const fields = useMemo(
    () => compareSheet(setSheet(sides, size)),
    [sides, size],
  );
  const shown = fields.filter(({ same, kind }) =>
    onlyDiffering ? !same && kind !== "note" : true,
  );
  const groups = [...new Set(shown.map(({ group }) => group))];
  const unweighed = sides.filter((side) => side.unweighed.length > 0);
  return (
    <section
      aria-label="Side by side"
      data-testid="compare-amounts"
      className="flex min-w-0 flex-col gap-3"
    >
      <Heading>Side by side</Heading>
      <p className="text-sm text-muted-foreground" data-testid="compare-size">
        {setSizeNote(sides, size)} Worked out by the app, not by AI.
        {sizes.length === 1 &&
          " They can't be brought to one size: one of them doesn't say enough."}
        {sides.some(({ firstOptions }) => firstOptions) &&
          " A recipe with choices is counted with the first of each."}
      </p>
      {sizes.length > 1 && (
        <div
          role="group"
          aria-label="Size to compare at"
          className="flex flex-wrap gap-2"
        >
          {sizes.map((each) => (
            <Button
              key={each}
              type="button"
              className="min-h-11 rounded-full px-3.5"
              variant={each === size ? "default" : "outline"}
              aria-pressed={each === size}
              onClick={() => setSize(each)}
            >
              {SIZE_NAMES[each]}
            </Button>
          ))}
        </div>
      )}
      <label className="flex min-h-11 cursor-pointer items-center gap-3 self-start">
        <Checkbox
          checked={onlyDiffering}
          onCheckedChange={(value) => setOnlyDiffering(value === true)}
          className="size-5"
          aria-label="Only what differs"
        />
        Only what differs
      </label>
      {groups.map((group) => (
        <div key={group} className="flex min-w-0 flex-col">
          <h4 className="text-sm font-semibold text-muted-foreground">
            {group}
          </h4>
          <ul className="divide-y divide-border border-b border-border">
            {shown
              .filter((field) => field.group === group)
              .map((field) => {
                const Row =
                  field.kind === "has"
                    ? DoesRow
                    : field.have === 1 && field.empty === "none"
                      ? OnlyRow
                      : FieldRow;
                return <Row key={field.key} field={field} sides={sides} />;
              })}
          </ul>
        </div>
      ))}
      {size === "weight" && unweighed.length > 0 && (
        <p
          className="text-sm text-muted-foreground"
          data-testid="compare-unweighed"
        >
          Not counted in the weight, as I don&apos;t know what they weigh:{" "}
          {unweighed
            .map((side) => `${listWords(side.unweighed)} (${side.name})`)
            .join("; ")}
          .
        </p>
      )}
    </section>
  );
}

const nameLink = (side: SetSide, className?: string) => (
  <Link
    href={`/recipe/${side.slug}`}
    className={cn(linkClass, "[overflow-wrap:anywhere]", className)}
  >
    {side.name}
  </Link>
);

function Compared({
  subject,
  result,
}: {
  subject: string;
  result: CompareResult;
}) {
  const { apart, shared, ways, unexplained, missing } = result;
  const { sides, fields, odd, order, typical, twins } = useMemo(() => {
    const { sides } = result;
    const fields = compareSheet(setSheet(sides));
    const far = distances(fields, sides.length);
    const odd = oddOneOut(fields, sides.length);
    return {
      sides,
      fields,
      odd,
      typical: sides.length > 2 ? mostUsual(fields, sides.length) : undefined,
      twins: nearlyTheSame(fields, sides.length),
      /* The furthest from the rest first: the ones worth reading. */
      order: sides
        .map((_, index) => index)
        .filter((index) => index !== odd)
        .sort((a, b) => far[b] - far[a]),
    };
  }, [result]);
  const bySlug = useMemo(
    () => new Map(sides.map((side) => [side.slug, side])),
    [sides],
  );
  const usual = usualWords(fields);
  const slugs = sides.map(({ slug }) => slug);
  const each = (index: number) => (
    <>
      <Differences
        slug={sides[index].slug}
        name={sides[index].name}
        differences={setsApart(fields, index)}
      />
      <Claims claims={apart[sides[index].slug] ?? []} sides={bySlug} />
    </>
  );
  return (
    <div className="flex min-w-0 flex-col gap-4" data-testid="compare-result">
      <div className="flex min-w-0 flex-col">
        <CardHeading className="font-display text-xl leading-snug font-semibold [overflow-wrap:anywhere]">
          {sides.length} recipes{subject ? `: ${subject}` : ""}
        </CardHeading>
        <div className="flex flex-wrap gap-x-4 text-sm">
          <Link
            href={compareSetHref(slugs, subject)}
            className={cn(linkClass, "inline-flex min-h-11 items-center")}
          >
            Change the set
          </Link>
          {sides.length <= COMPARE_MAX && (
            <Link
              href={compareHref(slugs)}
              className={cn(linkClass, "inline-flex min-h-11 items-center")}
            >
              See them in columns
            </Link>
          )}
        </div>
      </div>
      {[
        unexplained,
        missing?.length
          ? `Not here any more, so left out: ${listWords(missing)}.`
          : undefined,
      ].map(
        (note) =>
          note && (
            <p
              key={note}
              data-testid="compare-note"
              className="border-l-2 border-warning pl-2 text-sm"
            >
              {note}
            </p>
          ),
      )}

      {(shared.length > 0 || usual.length > 0) && (
        <section
          aria-label="What they share"
          data-testid="compare-shared"
          className="flex min-w-0 flex-col gap-2"
        >
          <Heading>What they share</Heading>
          <Claims claims={shared} sides={bySlug} named />
          {usual.length > 0 && (
            <p className="text-sm text-muted-foreground">
              Usually: {usual.slice(0, 8).join("; ")}.
            </p>
          )}
        </section>
      )}

      {ways.length > 1 && (
        <section
          aria-label="The ways they go"
          data-testid="compare-ways"
          className="flex min-w-0 flex-col gap-2"
        >
          <Heading>The ways they go</Heading>
          <ul className="divide-y divide-border border-y border-border">
            {ways.map((way) => (
              <li key={way.name} className="flex min-w-0 flex-col gap-1 py-3">
                <p className="font-semibold [overflow-wrap:anywhere]">
                  {upper(way.name)}
                </p>
                <Claims claims={[way.claim]} sides={bySlug} named />
                <p className="text-sm text-muted-foreground">
                  {listWords(
                    way.slugs.flatMap((slug) => bySlug.get(slug)?.name ?? []),
                  )}
                </p>
              </li>
            ))}
          </ul>
        </section>
      )}

      {odd !== undefined && (
        <section
          aria-label="The odd one out"
          data-testid="compare-odd"
          data-slug={sides[odd].slug}
          className="flex min-w-0 flex-col gap-2 rounded-lg border-2 border-primary bg-card p-3.5"
        >
          <p className="text-sm font-semibold text-primary">The odd one out</p>
          <CardHeading className="font-display text-lg leading-snug font-semibold">
            {nameLink(sides[odd])}
          </CardHeading>
          {each(odd)}
        </section>
      )}

      <section
        aria-label="What sets each apart"
        className="flex min-w-0 flex-col gap-2"
      >
        <Heading>
          {odd === undefined
            ? "What sets each apart"
            : "What sets the others apart"}
        </Heading>
        <ul className="divide-y divide-border border-y border-border">
          {order.map((index) => (
            <li
              key={sides[index].slug}
              data-testid="compare-recipe"
              data-slug={sides[index].slug}
              className="flex min-w-0 flex-col gap-1.5 py-3"
            >
              <p>
                {nameLink(sides[index], "font-semibold")}
                {index === typical && (
                  <span className="text-sm text-muted-foreground">
                    {" "}
                    · closest to them all
                  </span>
                )}
              </p>
              {each(index)}
            </li>
          ))}
        </ul>
        {twins.map(([a, b]) => (
          <p
            key={`${a}:${b}`}
            data-testid="compare-twins"
            className="text-sm text-muted-foreground"
          >
            {sides[a].name} and {sides[b].name} are made of nearly the same
            things.{" "}
            <Link
              href={compareHref([sides[a].slug, sides[b].slug])}
              className={cn(linkClass, "text-foreground")}
            >
              See those two
            </Link>
          </p>
        ))}
      </section>

      <Amounts sides={sides} />
    </div>
  );
}

/** A comparison's cards: the set to check, or the recipes compared. */
export function CompareResults({
  outcome,
  compare,
}: {
  outcome: CompareOutcome;
  compare?: CompareStart;
}) {
  return outcome.result ? (
    <Compared subject={outcome.subject} result={outcome.result} />
  ) : (
    <FoundSet outcome={outcome} {...(compare ? { compare } : {})} />
  );
}
