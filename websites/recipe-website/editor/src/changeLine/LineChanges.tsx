"use client";

import dynamic from "next/dynamic";
import { useCallback, useMemo, useState, type ReactNode } from "react";
import {
  ChangeLinesProvider,
  samePlace,
  type ChangeLines,
  type PageLine,
} from "recipe-website-common/components/View/ChangeLines";
import { moveTick } from "recipe-website-common/components/View/Ticks/cookProgress";
import type { HeldLine } from "recipe-website-common/util/changeLine";
import { useOffline } from "@/pwa/offlineState";

/* It brings the rules a change is read by, which only a change needs. */
const ChangeLineSheet = dynamic(() =>
  import("./ChangeLineSheet").then((sheet) => sheet.ChangeLineSheet),
);

/**
 * "Change a line" round a recipe's page, for its signed-in owner: the pencils
 * (`View/ChangeLines`) and the sheet one opens. Nothing is offered while the
 * editor is out of reach. A line keeps its tick when its words change.
 */
export function LineChanges({
  slug,
  children,
}: {
  slug: string;
  children: ReactNode;
}) {
  const offline = useOffline();
  const [on, setOn] = useState(false);
  const [held, setHeld] = useState<PageLine>();
  /* What the sheet was opened over: an Undo moves `held` on. */
  const [opened, setOpened] = useState<HeldLine>();
  const [changed, setChanged] = useState<HeldLine[]>([]);

  const change = useCallback((line: PageLine) => {
    setHeld(line);
    setOpened(line);
  }, []);
  const value = useMemo<ChangeLines | undefined>(
    () =>
      offline
        ? undefined
        : {
            on,
            setOn,
            change,
            isChanged: ({ place, stored }) =>
              changed.some(
                (one) => one.stored === stored && samePlace(one.place, place),
              ),
            history: `/recipe/${slug}/history`,
          },
    [change, changed, offline, on, slug],
  );

  return (
    <ChangeLinesProvider value={value}>
      {children}
      {held && opened && (
        <ChangeLineSheet
          recipe={slug}
          line={opened}
          onClose={() => {
            setHeld(undefined);
            setOpened(undefined);
          }}
          onWritten={({ place, text }, undone) => {
            moveTick(
              held.about,
              place.part === "step" ? "done" : "gathered",
              held.tick,
              text,
            );
            setHeld({ ...held, place, stored: text, tick: text });
            setChanged((before) => [
              ...before.filter((one) => !samePlace(one.place, place)),
              ...(undone ? [] : [{ place, stored: text }]),
            ]);
          }}
        />
      )}
    </ChangeLinesProvider>
  );
}
