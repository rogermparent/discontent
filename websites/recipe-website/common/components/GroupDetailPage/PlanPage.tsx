"use client";

import { useMemo } from "react";
import { hasRunSheet } from "../../util/planSheet";
import { isLeftoverRow } from "../../util/planDayItems";
import { StartToday } from "../PlanPrep";
import { ChopOncePanel } from "./ChopOnce";
import { CookList } from "./CookList";
import { DinnerClockList, DinnerClockPanel } from "./DinnerClock";
import { useDinnerClock } from "./dinnerClockState";
import { usePlanChanges } from "./planChange";
import { ChangeAnswer, PlanChangeDialog } from "./PlanChange";
import { PlanDays } from "./PlanDays";
import { PlanHead } from "./PlanHead";
import { PlanList } from "./PlanList";
import {
  MakeAheadPanel,
  ShelfPanel,
  ShoppingPanel,
  panelClass,
  useMakeAhead,
  usePlanShelf,
} from "./PlanRail";
import { usePlanMode } from "./planState";
import { usePlanPrep } from "./planPrepState";
import { RunSheet } from "./RunSheet";
import type { PlanPageProps } from "./types";

/**
 * A meal plan (43p1, canvas B "Plan at home, cook through it"): **Plan** —
 * the ordered list you edit, with a rail that answers "what do I need?"
 * (the shopping list, your shelf, what to make ahead) — and **Cook**, which
 * walks through it one recipe at a time. A wide screen opens on Plan, a
 * phone on Cook; the choice is kept per browser.
 *
 * The **Run sheet** (43p2, canvas C) is a third mode between them, offered
 * on every plan since 46h (`hasRunSheet`; Roger's 43-Dp2-1 pick — until then
 * only when a recipe's steps gave a bake or a chill): the same rows and
 * `planTimes` facts as a baking day's production schedule, "not set" where
 * the steps say nothing. It is never the default; a link's `?mode=sheet` or
 * this browser's last choice opens it.
 */
export function PlanPage({
  data,
  description,
  media,
  lookBack,
  appearsIn,
  images,
  editor,
  cooked,
  second,
  serverMode,
  serverDay,
  shoppingPanel,
  takeAway,
}: PlanPageProps) {
  /* 58e1: in a plan by day, the run sheet and Cook go through the cooks
   * only — a leftover lunch is eaten, not made again. */
  const cooking = useMemo(() => {
    if (!data.days) return data;
    const items = data.rows.map((row) => row.item);
    return {
      ...data,
      rows: data.rows.filter((row) => !isLeftoverRow(row.item, items)),
    };
  }, [data]);
  const sheet = useMemo(() => hasRunSheet(data.rows), [data.rows]);
  const [mode, setMode] = usePlanMode(serverMode, sheet);
  const shelf = usePlanShelf(data.slug, second);
  const makeAhead = useMakeAhead(data.rows);
  const prep = usePlanPrep(data, serverDay);
  const clock = useDinnerClock(cooking);
  const changes = usePlanChanges(data, editor, cooked, serverDay);
  return (
    <div
      className="flex flex-col gap-6 pt-4 pb-8 sm:pt-7 sm:pb-12"
      data-plan-mode={mode}
    >
      <PlanHead
        data={data}
        description={description}
        media={media}
        mode={mode}
        onMode={setMode}
        sheet={sheet}
        editor={editor}
      />
      {takeAway}
      <StartToday tasks={prep.due} className="max-w-xl" />
      {lookBack}
      {changes && !changes.open && (
        <ChangeAnswer
          changes={changes}
          editor={editor}
          page
          className="max-w-xl"
        />
      )}
      {changes && <PlanChangeDialog changes={changes} editor={editor} />}
      {mode === "plan" ? (
        <div className="flex flex-wrap items-start gap-8">
          {/* 58e1: a plan by day leads with its days, a whole line. */}
          {data.days && (
            <div className="w-full min-w-0">
              <PlanDays data={{ ...data, days: data.days }} />
            </div>
          )}
          <PlanList
            slug={data.slug}
            rows={data.rows}
            images={images}
            editor={editor}
            before={cooked?.before}
            changes={changes}
          />
          <aside
            aria-label="What this plan needs"
            className="flex max-w-full min-w-0 flex-[1_1_340px] flex-col gap-4 lg:max-w-[360px]"
          >
            {clock && (
              <DinnerClockPanel
                clock={clock}
                onOpen={() => setMode("cook")}
                className={panelClass}
              />
            )}
            {editor ? (
              <ShoppingPanel
                slug={data.slug}
                name={data.name}
                editor={editor}
              />
            ) : (
              shoppingPanel
            )}
            <ShelfPanel slug={data.slug} makeable={shelf} />
            <MakeAheadPanel
              slug={data.slug}
              summary={makeAhead}
              prep={prep}
              canEdit={Boolean(editor)}
            />
            {data.chop && <ChopOncePanel slug={data.slug} jobs={data.chop} />}
          </aside>
        </div>
      ) : mode === "sheet" ? (
        <RunSheet
          data={cooking}
          images={images}
          editor={editor}
          cooked={cooked}
          shelf={shelf}
          onMode={setMode}
        />
      ) : (
        <div className="flex w-full max-w-xl flex-col gap-6">
          {clock && <DinnerClockList clock={clock} />}
          <CookList
            slug={data.slug}
            rows={cooking.rows}
            images={images}
            editor={editor}
            cooked={cooked}
            shelf={shelf}
            makeAhead={makeAhead}
            prep={prep}
            chop={data.chop}
            changes={changes}
          />
        </div>
      )}
      {appearsIn}
    </div>
  );
}

export default PlanPage;
