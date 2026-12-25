import Link from "next/link";
import { buttonVariants } from "@discontent/component-library/components/ui/button";
import type {
  FoldPreview,
  FoldSide,
  PastFold,
} from "recipe-editor/controller/curation/recipeFold";
import { formatDurationLong } from "recipe-website-common/util/formatDuration";
import { hostnameLabel } from "recipe-website-common/util/hostnameLabel";
import { readTimeZone } from "@/settings";
import { ApartButton, UndoButton } from "./Buttons";
import { FoldForm } from "./FoldForm";
import { TwinPhoto } from "./TwinList";

/** One pair: the two side by side, what the fold does, and the button. */
export function FoldView({ preview }: { preview: FoldPreview }) {
  const { keep, folded, takes, blocked, notes, version } = preview;
  const follows = followWords(preview.follows);
  return (
    <>
      <header>
        <h1 className="m-0 font-display text-3xl font-bold tracking-tight [overflow-wrap:anywhere]">
          {blocked ? "These stay two recipes" : `Keep ${keep.name}`}
        </h1>
        <p className="mt-2 max-w-prose text-muted-foreground">
          {blocked ??
            `It stays as it is. ${folded.name} goes, and its old address opens this one.`}
        </p>
      </header>
      <div className="grid gap-4 md:grid-cols-2">
        <Side side={keep} title={blocked ? "One" : "Stays"} />
        <Side side={folded} title={blocked ? "The other" : "Goes"} />
      </div>
      {!blocked && (
        <>
          <div className="flex flex-wrap gap-2">
            <Link
              href={`/duplicates?${new URLSearchParams({ keep: folded.slug, fold: keep.slug })}`}
              prefetch={false}
              className={buttonVariants({
                variant: "outline",
                className: "h-auto min-h-11 whitespace-normal",
              })}
              data-testid="keep-the-other"
            >
              Keep {folded.name} instead
            </Link>
            <ApartButton
              slugs={[keep.slug, folded.slug]}
              names={[keep.name, folded.name]}
              apart
            />
          </div>
          <section data-testid="fold-follows">
            <h2 className="m-0 font-display text-lg font-semibold">
              What moves over to {keep.name}
            </h2>
            {follows.length > 0 ? (
              <ul className="mt-1 mb-0 list-disc pl-5 text-sm">
                {follows.map((words) => (
                  <li key={words}>{words}</li>
                ))}
              </ul>
            ) : (
              <p className="mt-1 text-sm text-muted-foreground">
                Nothing else uses {folded.name}.
              </p>
            )}
            {notes.map((note) => (
              <p
                key={note}
                className="mt-3 rounded-r-md border-l-4 border-warning bg-muted px-3 py-2 text-sm"
              >
                {note}
              </p>
            ))}
          </section>
          <FoldForm
            key={`${keep.slug} ${folded.slug} ${version}`}
            keep={{ slug: keep.slug, name: keep.name }}
            folded={{ slug: folded.slug, name: folded.name }}
            takes={takes}
            version={version}
          />
        </>
      )}
    </>
  );
}

function named(items: readonly { name: string }[]): string {
  const names = items.slice(0, 6).map(({ name }) => name);
  const more = items.length - names.length;
  return names.join(", ") + (more > 0 ? ` and ${more} more` : "");
}

function counted(count: number, one: string, many: string): string {
  return `${count} ${count === 1 ? one : many}`;
}

function followWords(follows: FoldPreview["follows"]): string[] {
  const { plans, recipes, tags, featured, shoppingItems, made } = follows;
  return [
    ...(plans.length > 0
      ? [`${counted(plans.length, "plan", "plans")}: ${named(plans)}`]
      : []),
    ...(recipes.length > 0
      ? [
          `${counted(recipes.length, "recipe that links", "recipes that link")} to it: ${named(recipes)}`,
        ]
      : []),
    ...(tags.length > 0
      ? [
          `${counted(tags.length, "tag page", "tag pages")} it is on by hand: ${named(tags)}`,
        ]
      : []),
    ...(shoppingItems > 0
      ? [`${counted(shoppingItems, "line", "lines")} on your shopping lists`]
      : []),
    ...(made > 0 ? [`${counted(made, "time", "times")} you made it`] : []),
    ...(featured > 0 ? ["Its place on the homepage"] : []),
  ];
}

function Side({ side, title }: { side: FoldSide; title: string }) {
  const times = [
    ...(side.prepTime ? [`prep ${formatDurationLong(side.prepTime)}`] : []),
    ...(side.cookTime ? [`cook ${formatDurationLong(side.cookTime)}`] : []),
    ...(side.totalTime ? [`total ${formatDurationLong(side.totalTime)}`] : []),
  ];
  const from =
    side.source && (side.source.name || hostnameLabel(side.source.url));
  const facts = [
    ...(side.makes ? [`Makes ${side.makes}`] : []),
    ...(times.length > 0 ? [`Takes ${times.join(", ")}`] : []),
    ...(from ? [`From ${from}`] : []),
    [
      counted(side.steps.length, "step", "steps"),
      ...(side.notes > 0 ? [counted(side.notes, "note", "notes")] : []),
    ].join(", "),
  ];
  return (
    <section
      aria-label={`${title}: ${side.name}`}
      className="flex min-w-0 flex-col gap-3 rounded-xl border bg-card p-4"
    >
      <p className="font-mono text-xs tracking-wide text-muted-foreground uppercase">
        {title}
      </p>
      <div className="flex items-center gap-3">
        <TwinPhoto slug={side.slug} image={side.image} />
        <h2 className="m-0 min-w-0 font-display text-lg leading-snug font-semibold [overflow-wrap:anywhere]">
          <Link
            href={`/recipe/${side.slug}`}
            prefetch={false}
            className="underline-offset-4 hover:underline"
          >
            {side.name}
          </Link>
        </h2>
      </div>
      <ul className="m-0 list-none p-0 text-sm">
        {facts.map((fact) => (
          <li key={fact}>{fact}</li>
        ))}
      </ul>
      {side.only.length > 0 ? (
        <div className="text-sm">
          <h3 className="m-0 text-sm font-semibold">Only in this one</h3>
          <ul className="mt-1 mb-0 list-disc pl-5">
            {side.only.map((line, at) => (
              <li key={`${at} ${line}`} className="[overflow-wrap:anywhere]">
                {line}
              </li>
            ))}
          </ul>
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">
          No ingredient the other doesn’t have.
        </p>
      )}
      {side.steps.length > 0 && (
        <details className="text-sm">
          <summary className="min-h-11 cursor-pointer py-3 font-semibold">
            Read its steps
          </summary>
          <ol className="m-0 flex list-decimal flex-col gap-2 pl-5">
            {side.steps.map((step, at) => (
              <li key={`${at} ${step}`} className="[overflow-wrap:anywhere]">
                {step}
              </li>
            ))}
          </ol>
        </details>
      )}
    </section>
  );
}

/** Folds that can still be undone; `h1` when it is a pair's own page. */
export async function FoldedView({
  folds,
  heading: Heading = "h2",
}: {
  folds: readonly PastFold[];
  heading?: "h1" | "h2";
}) {
  const timeZone = await readTimeZone();
  return (
    <section className="flex flex-col gap-2" data-testid="folded-lately">
      <Heading className="m-0 font-display text-xl font-semibold">
        {Heading === "h1" ? "These two are one now" : "Folded lately"}
      </Heading>
      <ul className="m-0 flex list-none flex-col p-0">
        {folds.map(({ commit, folded, keep, at }) => (
          <li
            key={commit}
            className="flex flex-wrap items-center justify-between gap-2 border-b py-2"
          >
            <span className="min-w-0 [overflow-wrap:anywhere]">
              {folded.name} into{" "}
              {/* By the folded address, which follows a later rename. */}
              <Link
                href={`/recipe/${folded.slug}`}
                prefetch={false}
                className="font-medium underline underline-offset-4"
              >
                {keep.name}
              </Link>{" "}
              <time dateTime={at} className="text-sm text-muted-foreground">
                {new Date(at).toLocaleDateString("en-US", {
                  month: "short",
                  day: "numeric",
                  year: "numeric",
                  timeZone,
                })}
              </time>
            </span>
            <UndoButton commit={commit} folded={folded.name} kept={keep.name} />
          </li>
        ))}
      </ul>
    </section>
  );
}
