import { readContentIndex } from "@discontent/cms/content/readContentIndex";
import { groupContentConfig } from "../groupContentConfig";
import type { GroupEntryKey, GroupEntryValue } from "../types";
import { localDay } from "../../util/holidays";
import {
  currentReviewYear,
  reviewYears,
  yearReview,
  type YearGroupRow,
  type YearReview,
} from "../yearReview";
import { getSearchCorpus } from "./read";
import { tagTermReads } from "./readTagTerms";

/**
 * `/year/<year>`'s reads: the whole recipe index (the search corpus's shared
 * read), the whole plan index and the tag tree. Whole, because a cuisine is
 * new only against every year before. The two index reads are uncached, as
 * the search corpus's is: the editor's page is a request's, for one reader,
 * and the export builds it once.
 */
async function readRows() {
  const [{ recipes }, { entries: groups }] = await Promise.all([
    getSearchCorpus(),
    readContentIndex<GroupEntryValue, GroupEntryKey, YearGroupRow>({
      config: groupContentConfig,
      map: ({ key: [date, slug], value: { name, kind, tags, items } }) => ({
        slug,
        date,
        name,
        kind,
        ...(tags ? { tags } : {}),
        itemCount: items.length,
      }),
    }),
  ]);
  return { recipes, groups };
}

const yearsOf = ({ recipes, groups }: Awaited<ReturnType<typeof readRows>>) =>
  reviewYears(recipes, groups, localDay(new Date()));

/** Every year there is a page for, newest first. */
export async function readReviewYears(): Promise<number[]> {
  return yearsOf(await readRows());
}

/** The year `/year` opens; `undefined` in an empty book. */
export async function readCurrentReviewYear(): Promise<number | undefined> {
  return currentReviewYear(await readReviewYears(), localDay(new Date()));
}

/** One year, and the years either side that have a page; `null` for none. */
export async function readYearReview(year: number): Promise<{
  review: YearReview;
  earlier?: number;
  later?: number;
} | null> {
  const [rows, tree] = await Promise.all([
    readRows(),
    tagTermReads.tree.read(),
  ]);
  const years = yearsOf(rows);
  const at = years.indexOf(year);
  if (at < 0) return null;
  return {
    review: yearReview({ year, ...rows, tree }),
    ...(at + 1 < years.length ? { earlier: years[at + 1] } : {}),
    ...(at > 0 ? { later: years[at - 1] } : {}),
  };
}
