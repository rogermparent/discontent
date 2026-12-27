"use client";

import { useMemo, useState, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Layers, Plus } from "lucide-react";
import { Button } from "@discontent/component-library/components/ui/button";
import { applyChanges } from "../controller/changes";
import type { TodoData } from "../controller/read";
import type { TodoButtons } from "../controller/types";
import { ClashCard, CopyBar } from "./CopyBar";
import { deletedLists } from "./history";
import { ListSheet } from "./ListSheets";
import { useButtons } from "./useButtons";
import { useSync } from "./useSync";

/** All the lists, the ones seen together, and the ones that were deleted. */
export function HomeScreen({
  data: { now: read, timeline, copy },
  owner,
  heading,
  buttons,
  kept,
  children,
}: {
  data: TodoData;
  owner: string;
  heading: string;
  buttons: TodoButtons;
  /** The device kept this page, and the app is out of reach (`KeptScreen`). */
  kept?: boolean;
  /** The site's own, at the end: who is signed in, say. */
  children?: ReactNode;
}) {
  const router = useRouter();
  const sync = useSync(copy, { kept });
  const { changes } = sync;
  const now = useMemo(() => applyChanges(read, changes), [read, changes]);
  const { press, pending, problem } = useButtons(sync);
  const [sheet, setSheet] = useState<"list" | "together">();
  const gone = useMemo(
    () => deletedLists(timeline, now.lists),
    [timeline, now.lists],
  );
  const progress = (lists: readonly string[]) => {
    const todos = now.todos.filter(({ list }) => lists.includes(list));
    return todos.length === 0
      ? "Nothing on it yet"
      : `${todos.filter(({ done }) => done).length} of ${todos.length} done`;
  };
  const names = (lists: readonly string[]) =>
    now.lists
      .filter(({ id }) => lists.includes(id))
      .map(({ name }) => name)
      .join(", ");

  return (
    <>
      <header className="space-y-1">
        <h1 className="text-3xl font-extrabold">{heading}</h1>
        <CopyBar
          owner={owner}
          copy={copy}
          sync={sync}
          pending={pending}
          setOffline={(offline) => press(() => buttons.setOffline(offline))}
        />
      </header>
      {problem && !sheet && (
        <p role="alert" className="text-destructive font-semibold">
          {problem}
        </p>
      )}
      {sync.answer?.state === "clash" && sync.answer.clashes && (
        <ClashCard
          key={JSON.stringify(sync.answer.clashes)}
          clashes={sync.answer.clashes}
          settle={sync.now}
        />
      )}

      <main className="space-y-8">
        <section aria-labelledby="lists" className="space-y-3">
          <h2 id="lists" className="text-lg font-bold">
            Lists
          </h2>
          {now.lists.length === 0 && (
            <p className="text-muted-foreground text-lg">
              Start one, and everything that happens to it is kept.
            </p>
          )}
          <ul className="divide-y">
            {now.lists.map((list) => (
              <li key={list.id}>
                <ListLink
                  href={`/list/${list.id}`}
                  name={list.name}
                  about={progress([list.id])}
                />
              </li>
            ))}
          </ul>
          <Button
            type="button"
            className="h-11 w-full text-base"
            onClick={() => setSheet("list")}
          >
            <Plus aria-hidden />
            New list
          </Button>
        </section>

        {(now.lists.length > 1 || now.together.length > 0) && (
          <section aria-labelledby="together" className="space-y-3">
            <h2 id="together" className="text-lg font-bold">
              Seen together
            </h2>
            <ul className="divide-y">
              {now.together.map((one) => (
                <li key={one.id}>
                  <ListLink
                    href={`/together/${one.id}`}
                    name={one.name}
                    about={`${names(one.lists)}. ${progress(one.lists)}`}
                  />
                </li>
              ))}
            </ul>
            <Button
              type="button"
              variant="outline"
              className="h-11 w-full text-base"
              disabled={now.lists.length < 2}
              onClick={() => setSheet("together")}
            >
              <Layers aria-hidden />
              See lists together
            </Button>
          </section>
        )}

        {gone.length > 0 && (
          <details>
            <summary className="flex min-h-11 cursor-pointer items-center text-lg font-bold">
              Deleted lists ({gone.length})
            </summary>
            <ul className="divide-y">
              {gone.map(({ id, name, save }) => (
                <li key={id} className="flex min-h-14 items-center gap-3">
                  <span className="min-w-0 flex-1 text-lg break-words">
                    {name}
                  </span>
                  <Button
                    type="button"
                    variant="outline"
                    className="h-11"
                    disabled={pending}
                    aria-label={`Bring back “${name}”`}
                    onClick={() => press(() => buttons.putBackList(id, save))}
                  >
                    Bring back
                  </Button>
                </li>
              ))}
            </ul>
          </details>
        )}
        {children}
      </main>

      {sheet && (
        <ListSheet
          key={sheet}
          heading={sheet === "list" ? "New list" : "See lists together"}
          about={
            sheet === "list"
              ? "You can see it on its own or with others."
              : "Pick two or more. Each todo stays on its own list."
          }
          lists={sheet === "together" ? now.lists : undefined}
          save={sheet === "list" ? "Start it" : "See them together"}
          pending={pending}
          problem={problem}
          onSave={(name, picked) =>
            press(
              () =>
                sheet === "list"
                  ? buttons.createList(name)
                  : buttons.createTogether(name, picked),
              ({ id }) => {
                setSheet(undefined);
                router.push(`/${sheet}/${id}`);
              },
            )
          }
          close={() => setSheet(undefined)}
        />
      )}
    </>
  );
}

function ListLink({
  href,
  name,
  about,
}: {
  href: string;
  name: string;
  about: string;
}) {
  return (
    <Link
      href={href}
      className="hover:bg-accent focus-visible:ring-ring -mx-2 block min-h-14 rounded-md px-2 py-2 outline-none focus-visible:ring-[3px]"
    >
      <span className="block text-lg leading-snug font-semibold break-words">
        {name}
      </span>
      <span className="text-muted-foreground block text-sm">{about}</span>
    </Link>
  );
}
