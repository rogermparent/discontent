"use client";

import { useId, useRef, type ReactNode } from "react";
import { Button } from "@discontent/component-library/components/ui/button";
import { Input } from "@discontent/component-library/components/ui/input";
import { Textarea } from "@discontent/component-library/components/ui/textarea";
import { ADDRESS_FIELD, KIND_CONFIGS, type Field, type Kind } from "./kinds";
import {
  canPutBack,
  diffLines,
  draftSlug,
  draftValues,
  fileLines,
  isDirty,
  lastOf,
  touchedBy,
  untouched,
  type Samples,
} from "./model";
import { Preview } from "./Preview";
import { useTryIt } from "./useTryIt";

/*
 * The home page as a working editor.
 *
 * Three panes and one record: what you type, the file it becomes, and the page
 * that file makes. It runs in the visitor's browser and saves nothing anywhere
 * else, which the page says beside the title.
 */

/** The panes a screen reader and a keyboard reach in reading order. */
function Pane({
  title,
  testId,
  children,
}: {
  title: string;
  testId: string;
  children: ReactNode;
}) {
  const id = useId();
  return (
    <section
      aria-labelledby={id}
      data-testid={testId}
      className="flex min-w-0 flex-col overflow-hidden rounded-lg border border-border bg-card text-card-foreground"
    >
      <h2
        id={id}
        className="bg-primary px-5 py-2.5 text-base font-semibold text-primary-foreground"
      >
        {title}
      </h2>
      <div className="grow p-5">{children}</div>
    </section>
  );
}

function FormField({
  field,
  value,
  onChange,
}: {
  field: Field;
  value: string;
  onChange: (value: string) => void;
}) {
  const id = useId();
  const shared = {
    id,
    value,
    autoComplete: "off",
    "aria-describedby": field.hint ? `${id}-hint` : undefined,
  };
  return (
    <div>
      <label htmlFor={id} className="mb-1 block text-sm font-semibold">
        {field.label}
      </label>
      {field.type === "lines" ? (
        <Textarea
          {...shared}
          onChange={(event) => onChange(event.target.value)}
          className="min-h-32"
        />
      ) : (
        <Input {...shared} onChange={(event) => onChange(event.target.value)} />
      )}
      {field.hint && (
        <p id={`${id}-hint`} className="mt-1 text-sm text-muted-foreground">
          {field.hint}
        </p>
      )}
    </div>
  );
}

/** Past the diff's sign and the line's own spaces, and two more. */
function hangingIndent(line: string) {
  const depth = line.length - line.trimStart().length + 4;
  return {
    paddingLeft: `calc(1.25rem + ${depth}ch)`,
    textIndent: `-${depth}ch`,
  };
}

const DIFF_STYLE = {
  same: { className: "", sign: " ", spoken: "" },
  removed: { className: "bg-destructive/15", sign: "-", spoken: "Removed: " },
  added: { className: "bg-success/20", sign: "+", spoken: "Added: " },
} as const;

const SWAPS: Array<{ kind: Kind; name: string; text: string }> = [
  {
    kind: "recipe",
    name: "A recipe",
    text: "Ingredients with real fractions, so the page can scale them.",
  },
  {
    kind: "project",
    name: "This portfolio",
    text: "The work listed below is content too. Here is the first of it.",
  },
  {
    kind: "resume",
    name: "A résumé",
    text: "Copy one for each job, change what matters, and print it.",
  },
];

export function TryIt({
  statement,
  samples,
}: {
  statement?: string;
  samples: Samples;
}) {
  const { state, setKind, edit, save, putBack, startOver } = useTryIt(samples);
  const top = useRef<HTMLDivElement>(null);

  const { kind } = state;
  const config = KIND_CONFIGS[kind];
  const saves = state.saves[kind];
  const last = lastOf(saves);
  const dirty = isDirty(state, kind);
  const values = draftValues(state, kind);
  const slug = draftSlug(state, kind);
  const file = diffLines(
    fileLines(config.toRecord(last.values)),
    fileLines(config.toRecord(values)),
  );
  const touched =
    saves.length > 1 ? touchedBy(kind, saves[saves.length - 2], last) : [];
  const pristine =
    !dirty && saves.length === samples[kind].length && kind === "recipe";

  return (
    <>
      <div className="border-b border-border bg-secondary text-secondary-foreground">
        <div
          ref={top}
          className="mx-auto w-full max-w-5xl scroll-mt-[calc(var(--sticky-chrome-offset)+1rem)] px-4 py-10 sm:px-6 sm:py-14"
        >
          <div className="grid gap-4 md:grid-cols-[3fr_2fr] md:items-end md:gap-10">
            <h1 className="text-balance font-display text-4xl font-bold leading-[1.08] tracking-tight sm:text-5xl">
              {statement ?? "Change something, and see what a save does."}
            </h1>
            <p className="max-w-prose">
              Edit it here. The file, its history and the page follow along.
              Your changes stay in this browser tab.
            </p>
          </div>

          <div className="mt-8 grid gap-4 lg:grid-cols-3">
            <Pane title={config.editorTitle} testId="try-editor">
              <form
                className="flex flex-col gap-4"
                onSubmit={(event) => {
                  event.preventDefault();
                  save();
                }}
              >
                {[...config.fields, ADDRESS_FIELD].map((field) => (
                  <FormField
                    key={`${kind}-${field.name}`}
                    field={field}
                    value={state.drafts[kind][field.name] ?? ""}
                    onChange={(value) => edit(field.name, value)}
                  />
                ))}
                <div className="flex flex-wrap items-center gap-3">
                  {/* `aria-disabled`, not `disabled`: focus stays on the button
                      after the save that makes it do nothing. */}
                  <Button
                    type="submit"
                    size="lg"
                    aria-disabled={!dirty}
                    className="aria-disabled:opacity-60"
                  >
                    Save
                  </Button>
                  {!pristine && (
                    <Button
                      type="button"
                      variant="outline"
                      size="lg"
                      onClick={startOver}
                    >
                      Start over
                    </Button>
                  )}
                </div>
                <p role="status" className="text-sm">
                  {dirty ? (
                    "Not saved yet."
                  ) : (
                    <>
                      Saved.{" "}
                      <a
                        href="#touched"
                        className="underline decoration-primary underline-offset-4 hover:text-primary"
                      >
                        See what it touched
                      </a>
                    </>
                  )}
                </p>
              </form>
            </Pane>

            <Pane title="What gets saved" testId="try-file">
              <p className="font-mono text-xs text-muted-foreground wrap-anywhere">
                {config.directory}/{slug}/{config.filename}
              </p>
              <pre className="mt-3 -mx-5 whitespace-pre-wrap font-mono text-sm leading-relaxed wrap-anywhere">
                {file.map(({ type, text }, index) => {
                  const { className, sign, spoken } = DIFF_STYLE[type];
                  return (
                    <span
                      key={index}
                      className={`block pr-5 ${className}`}
                      // A line too long for the pane carries on under itself.
                      style={hangingIndent(text)}
                    >
                      <span className="sr-only">{spoken}</span>
                      <span aria-hidden>{sign} </span>
                      {text}
                    </span>
                  );
                })}
              </pre>
              <div className="-mx-5 mt-5 border-t border-border px-5 pt-4">
                <h3 className="text-sm font-semibold">History</h3>
                <ol data-testid="try-history" className="mt-1">
                  {saves
                    .map((one, index) => ({ one, index }))
                    .reverse()
                    .slice(0, 5)
                    .map(({ one, index }) => (
                      <li
                        key={index}
                        className="flex min-h-10 items-center justify-between gap-3 text-sm"
                      >
                        <span className="min-w-0 wrap-anywhere">
                          {one.message}
                        </span>
                        {canPutBack(state, kind, index) && (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            aria-label={`Put back save ${index + 1}: ${one.message}`}
                            onClick={() => putBack(index)}
                          >
                            Put back
                          </Button>
                        )}
                      </li>
                    ))}
                </ol>
              </div>
            </Pane>

            <Pane title="The page it makes" testId="try-page">
              <Preview kind={kind} values={values} />
            </Pane>
          </div>

          <div className="mt-4 grid gap-x-10 gap-y-4 rounded-lg bg-primary p-6 text-primary-foreground sm:grid-cols-3">
            {[
              ["It’s a file", "There’s no database to back up or move."],
              [
                "It has a history",
                "Every save is a commit you can go back to.",
              ],
              ["It’s a static page", "Any host can serve it."],
            ].map(([fact, detail]) => (
              <p key={fact}>
                <strong className="block text-lg font-semibold">{fact}</strong>
                {detail}
              </p>
            ))}
          </div>
        </div>
      </div>

      <div className="mx-auto w-full max-w-5xl px-4 sm:px-6">
        <section
          id="touched"
          aria-labelledby="touched-title"
          className="scroll-mt-[calc(var(--sticky-chrome-offset)+1rem)] pt-14"
        >
          <h2
            id="touched-title"
            className="font-display text-3xl font-bold tracking-tight"
          >
            What your last save touched
          </h2>
          <p className="mt-3 max-w-prose">
            One item shows up in more places than its own page. The engine works
            out which, updates those, and leaves the rest alone.
          </p>
          <div className="mt-6 grid gap-6 lg:grid-cols-[3fr_2fr]">
            <dl data-testid="try-touched" className="border-t border-border">
              {touched.map(({ what, how }) => (
                <div
                  key={what}
                  className="grid gap-x-6 border-b border-border py-3 sm:grid-cols-[14rem_1fr]"
                >
                  <dt className="font-semibold wrap-anywhere">{what}</dt>
                  <dd className="text-muted-foreground wrap-anywhere">{how}</dd>
                </div>
              ))}
            </dl>
            <p className="self-start rounded-lg bg-secondary p-6 text-secondary-foreground">
              {untouched(kind)}
            </p>
          </div>
        </section>

        <section aria-labelledby="swap-title" className="pt-14">
          <h2
            id="swap-title"
            className="font-display text-3xl font-bold tracking-tight"
          >
            Now swap the recipe for something else
          </h2>
          <p className="mt-3 max-w-prose">
            Most of a recipe editor isn’t about recipes. Discontent, the CMS
            ecosystem under this site, does the saving, the history and the
            addresses for any kind of content.
          </p>
          <div className="mt-6 grid gap-3">
            {SWAPS.map(({ kind: other, name, text }) => (
              <div
                key={other}
                className="flex flex-wrap items-center gap-x-6 gap-y-1 rounded-lg border border-border bg-card p-4 text-card-foreground sm:px-6"
              >
                <h3 className="grow text-lg font-semibold sm:w-44 sm:grow-0">
                  {name}
                </h3>
                <p className="order-last w-full text-muted-foreground sm:order-none sm:w-auto sm:flex-1">
                  {text}
                </p>
                <Button
                  type="button"
                  variant={other === kind ? "default" : "outline"}
                  size="lg"
                  aria-pressed={other === kind}
                  aria-label={`${other === kind ? "Editing" : "Edit"}: ${name}`}
                  onClick={() => {
                    setKind(other);
                    top.current?.scrollIntoView({ block: "start" });
                  }}
                >
                  {other === kind ? "Editing" : "Edit"}
                </Button>
              </div>
            ))}
          </div>
        </section>
      </div>
    </>
  );
}

export default TryIt;
