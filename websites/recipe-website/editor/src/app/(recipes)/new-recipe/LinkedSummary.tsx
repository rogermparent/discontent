"use client";

import Link from "next/link";
import { useId, useState } from "react";
import { Button } from "@discontent/component-library/components/ui/button";
import { Input } from "@discontent/component-library/components/ui/input";
import type {
  LinkedRecipeItem,
  LinkedReport,
} from "recipe-editor/controller/curation/linkedImport";
import { renameLinkedAction } from "./linkedActions";

/**
 * What the import did with the recipes its page links to (50e), on the
 * import panel once it is done: "Also imported: Poached Pears", "Linked to
 * your Poached Pears", each a link to the recipe, and the links that were
 * not recipes or could not be read. The lines it rewrote are marked in the
 * Ingredients section.
 *
 * A linked recipe saved under its site's suffix because another source's
 * recipe has its slug (e06) says so, with **Change the address**: a field and
 * Rename, which moves it (`renameLinkedAction`) and — through `onRenamed` —
 * points this recipe's lines at the new slug before it is saved.
 * `renames` maps the slug the import saved each at to where it is now.
 */
export function LinkedSummary({
  report,
  renames = {},
  onRenamed,
}: {
  report?: LinkedReport;
  renames?: Readonly<Record<string, string>>;
  onRenamed?(saved: string, now: string): void;
}) {
  if (!report) return null;
  const imported = report.recipes.filter(
    (item) => item.status === "imported" && item.slug,
  );
  const existing = report.recipes.filter(
    (item) => item.status === "existing" && item.slug,
  );
  const dropped = report.recipes.filter(
    (item) => item.status === "failed" || item.status === "not-a-recipe",
  );
  if (!imported.length && !existing.length && !dropped.length) return null;
  const now = (item: LinkedRecipeItem) =>
    renames[item.slug!] ?? (item.slug as string);
  const links = (items: typeof imported) =>
    items.map((item, index) => (
      <span key={item.slug}>
        {index > 0 ? ", " : null}
        <Link
          href={`/recipe/${encodeURIComponent(now(item))}`}
          className="underline underline-offset-2"
          target="_blank"
        >
          {item.name ?? item.slug}
        </Link>
      </span>
    ));
  return (
    <ul
      className="mt-1 flex flex-col gap-0.5 text-sm"
      data-testid="import-linked"
    >
      {imported.length ? (
        <li data-testid="import-linked-imported">
          <span className="font-medium">Also imported:</span> {links(imported)}
          <span className="text-muted-foreground">
            {" "}
            — linked from this page, each saved now as its own recipe
          </span>
        </li>
      ) : null}
      {imported
        .filter((item) => item.renamedFrom)
        .map((item) => (
          <RenamedItem
            key={item.slug}
            item={item}
            now={now(item)}
            onRenamed={onRenamed}
          />
        ))}
      {existing.length ? (
        <li data-testid="import-linked-existing">
          <span className="font-medium">Linked to your</span> {links(existing)}
        </li>
      ) : null}
      {dropped.map((item) => (
        <li key={item.url} className="text-muted-foreground">
          Not followed: {item.text || item.url} — {item.reason}
        </li>
      ))}
      {report.lines.length ? (
        <li className="text-muted-foreground">
          {report.lines.length === 1
            ? "1 ingredient line now links it"
            : `${report.lines.length} ingredient lines now link them`}{" "}
          — marked below, to keep or undo.
        </li>
      ) : null}
    </ul>
  );
}

/**
 * e06: "Poached Pears is saved as poached-pears-zoebakes — poached-pears is
 * your other recipe (…)", and the way to change it.
 */
function RenamedItem({
  item,
  now,
  onRenamed,
}: {
  item: LinkedRecipeItem;
  now: string;
  onRenamed?(saved: string, now: string): void;
}) {
  const id = useId();
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(now);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string>();
  const name = item.name ?? item.slug!;
  const moved = now !== item.slug;
  const rename = async () => {
    setBusy(true);
    setMessage(undefined);
    try {
      const done = await renameLinkedAction(now, value);
      if (done.slug) {
        onRenamed?.(item.slug!, done.slug);
        setValue(done.slug);
        setEditing(false);
      } else {
        setMessage(done.message ?? "It was not renamed.");
      }
    } catch (error) {
      setMessage(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(false);
    }
  };
  return (
    <li data-testid="import-linked-renamed" className="flex flex-col gap-1">
      <span>
        <span className="font-medium">{name}</span>{" "}
        {moved ? (
          <>
            is at <span className="font-mono text-xs">{now}</span> now — this
            recipe&rsquo;s lines link it there.
          </>
        ) : (
          <>
            is saved as <span className="font-mono text-xs">{now}</span>:{" "}
            <span className="font-mono text-xs">{item.renamedFrom}</span> is
            your {item.takenBy?.name ?? "other recipe"}
            {item.takenBy?.site ? `, from ${item.takenBy.site}` : ""}.
          </>
        )}{" "}
        {editing ? null : (
          <Button
            type="button"
            variant="link"
            size="sm"
            className="h-auto min-h-6 px-0"
            onClick={() => {
              setValue(now);
              setEditing(true);
            }}
          >
            Change the address
          </Button>
        )}
      </span>
      {editing ? (
        <span className="flex flex-wrap items-center gap-2">
          <label htmlFor={`${id}-slug`} className="sr-only">
            New address for {name}
          </label>
          <Input
            id={`${id}-slug`}
            value={value}
            onChange={(event) => setValue(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                void rename();
              }
            }}
            className="h-8 w-64 max-w-full font-mono text-xs"
            disabled={busy}
          />
          <Button
            type="button"
            size="sm"
            onClick={() => void rename()}
            disabled={busy || !value.trim()}
          >
            {busy ? "Renaming…" : "Rename"}
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => {
              setEditing(false);
              setMessage(undefined);
            }}
            disabled={busy}
          >
            Cancel
          </Button>
        </span>
      ) : null}
      {message ? (
        <span role="alert" className="text-destructive">
          {message}
        </span>
      ) : null}
    </li>
  );
}
