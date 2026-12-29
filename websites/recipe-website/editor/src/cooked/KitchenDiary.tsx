"use client";

import Link from "next/link";
import { useState, type ReactNode } from "react";
import { ChevronLeftIcon, ChevronRightIcon, PencilIcon } from "lucide-react";
import { Button } from "@discontent/component-library/components/ui/button";
import {
  changeCooked,
  forgetCooked,
} from "recipe-editor/controller/actions/cooked";
import {
  diaryDayText,
  diaryMonthText,
  diaryTimesText,
  type DiaryEntry,
  type DiaryMonth,
} from "recipe-website-common/util/cookedEntry";
import { formatDurationLong } from "recipe-website-common/util/formatDuration";
import { useOffline } from "@/pwa/offlineState";
import { CookedForm, useFocusBack } from "./CookedForm";
import { CookedPhoto } from "./CookedPhoto";

/** An entry as the page draws it. */
export interface DiaryRow extends DiaryEntry {
  /** The recipe's own picture, or its initial, for one without a photo. */
  picture: ReactNode;
  /** The recipe is still here to open. */
  open: boolean;
}

/** Photos at the top of a month: two rows of three. */
const MOSAIC = 6;

const LINK =
  "underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring";

const dishes = (count: number) => `${count} ${count === 1 ? "dish" : "dishes"}`;

function Row({ entry }: { entry: DiaryRow }) {
  const offline = useOffline();
  const [editing, setEditing] = useState(false);
  const button = useFocusBack(editing);
  const day = diaryDayText(entry.date);
  if (editing) {
    return (
      <li className="py-3">
        <CookedForm
          start={{
            date: entry.date,
            note: entry.note ?? "",
            photo: entry.photo,
            minutes: entry.minutes,
          }}
          save={(fields, photo) =>
            changeCooked(entry.recipe, entry.id, fields, photo)
          }
          remove={() => forgetCooked(entry.recipe, entry.id)}
          onClose={() => setEditing(false)}
        />
      </li>
    );
  }
  return (
    <li
      className="flex flex-row items-start gap-3 py-3"
      data-testid="diary-entry"
    >
      {entry.photo ? (
        <CookedPhoto
          photo={entry.photo}
          title={entry.name}
          day={day}
          className="size-14"
        />
      ) : (
        <div className="size-14 shrink-0 overflow-hidden rounded-md bg-muted">
          {entry.picture}
        </div>
      )}
      <div className="flex min-w-0 flex-1 flex-col">
        {entry.open ? (
          <Link
            href={`/recipe/${entry.recipe}`}
            className={`self-start font-semibold break-words ${LINK}`}
          >
            {entry.name}
          </Link>
        ) : (
          <p className="font-semibold break-words">{entry.name}</p>
        )}
        <p className="text-sm text-muted-foreground">
          <time dateTime={entry.date}>{day}</time> ·{" "}
          {diaryTimesText(entry.times)}
          {entry.minutes && ` · ${formatDurationLong(entry.minutes)}`}
        </p>
        {entry.note && (
          <p className="text-sm break-words whitespace-pre-line italic">
            {entry.note}
          </p>
        )}
      </div>
      {!offline && (
        <Button
          ref={button}
          type="button"
          size="icon"
          variant="ghost"
          aria-label={`Edit ${entry.name}, ${day}`}
          onClick={() => setEditing(true)}
        >
          <PencilIcon aria-hidden />
        </Button>
      )}
    </li>
  );
}

function MonthLink({
  to,
  year,
  newer,
}: {
  to: DiaryMonth;
  year: string;
  newer?: boolean;
}) {
  const name = diaryMonthText(to.month, year);
  return (
    <Button asChild variant="outline" size="sm">
      <Link href={`/made?month=${to.month}`} data-testid="diary-month">
        {!newer && <ChevronLeftIcon aria-hidden />}
        {name}
        {newer && <ChevronRightIcon aria-hidden />}
      </Link>
    </Button>
  );
}

/**
 * The kitchen diary (72c): everything marked Made it, a month at a time, the
 * cook's own photos over the days. The cook's alone; the public site has no
 * such page.
 */
export function KitchenDiary({
  months,
  month,
  entries,
  year,
}: {
  /** Newest first. */
  months: DiaryMonth[];
  month?: string;
  entries: DiaryRow[];
  /** This year, whose months need no year. */
  year: string;
}) {
  const at = months.findIndex((each) => each.month === month);
  const newer = months[at - 1];
  const older = months[at + 1];
  const photos = entries.filter(({ photo }) => photo).slice(0, MOSAIC);
  return (
    <div className="mx-auto flex w-full max-w-xl flex-col gap-4 py-6">
      <div className="flex flex-col gap-1">
        <h1 className="font-display text-3xl font-bold tracking-tight">
          Kitchen diary
        </h1>
        {month ? (
          <p className="text-muted-foreground" data-testid="diary-count">
            {dishes(entries.length)} cooked in {diaryMonthText(month, year)}
          </p>
        ) : (
          <p className="text-muted-foreground">
            Nothing yet. Press Made it on a recipe, or tick a dish off a plan,
            and it is here with its day, your note and your photo.
          </p>
        )}
      </div>
      {photos.length > 0 && (
        <ul
          aria-label="Your photos"
          className="grid grid-cols-3 gap-1.5"
          data-testid="diary-photos"
        >
          {photos.map((entry) => (
            <li key={entry.id}>
              <CookedPhoto
                photo={entry.photo!}
                title={entry.name}
                day={diaryDayText(entry.date)}
                className="aspect-square w-full"
              />
            </li>
          ))}
        </ul>
      )}
      {entries.length > 0 && (
        <ol className="divide-y divide-border">
          {entries.map((entry) => (
            <Row key={entry.id} entry={entry} />
          ))}
        </ol>
      )}
      {(older || newer) && (
        <nav
          aria-label="Months"
          className="flex flex-row flex-wrap justify-between gap-2"
        >
          {older ? <MonthLink to={older} year={year} /> : <span />}
          {newer && <MonthLink to={newer} year={year} newer />}
        </nav>
      )}
      {months.length > 2 && (
        <details>
          <summary className="min-h-6 cursor-pointer text-sm font-medium">
            All months
          </summary>
          <ul className="mt-1 columns-2 gap-4 text-sm">
            {months.map((each) => (
              <li key={each.month}>
                <Link
                  href={`/made?month=${each.month}`}
                  aria-current={each.month === month ? "page" : undefined}
                  className={`inline-flex min-h-7 items-center gap-1.5 text-primary ${LINK}`}
                >
                  {diaryMonthText(each.month, year)}
                  <span className="text-muted-foreground tabular-nums">
                    · {each.count}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}
