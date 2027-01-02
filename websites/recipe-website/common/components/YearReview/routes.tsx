import { notFound } from "next/navigation";
import {
  readReviewYears,
  readYearReview,
} from "../../controller/data/readYearReview";
import { exportTimeZone, yearPagesPublic } from "../../config/yearPages";
import { ServerPhoto } from "./ServerPhoto";
import { parseYear, yearTitle } from "./shared";
import { YearReview } from ".";

/**
 * The year pages' routes, shared by both apps. The editor's route files check
 * the session themselves (this module can't import `auth`); the export's go
 * through `exportYearRoute`, which has no page unless the owner turned them
 * on (`config/yearPages.ts`).
 */

type YearParams = { params: Promise<{ year: string }> };

export async function yearRoute({ params }: YearParams, timeZone?: string) {
  const year = parseYear((await params).year);
  const found =
    year === undefined ? null : await readYearReview(year, timeZone);
  if (!found) notFound();
  return <YearReview {...found} Photo={ServerPhoto} />;
}

export async function generateYearMetadata({ params }: YearParams) {
  const year = parseYear((await params).year);
  return { title: year === undefined ? "Not found" : yearTitle(year) };
}

/** The public site's `/year/<year>`: a 404 while the setting is off. */
export async function exportYearRoute(props: YearParams) {
  if (!yearPagesPublic()) notFound();
  return yearRoute(props, exportTimeZone());
}

/**
 * The years the export emits: every one with something in it, when the
 * setting is on. Never empty, which `output: "export"` rejects: otherwise one
 * placeholder that answers 404, as `readHolidaySlugs` has.
 */
export async function generateExportYearStaticParams(): Promise<
  { year: string }[]
> {
  const years = yearPagesPublic()
    ? await readReviewYears(exportTimeZone())
    : [];
  return years.length > 0
    ? years.map((year) => ({ year: String(year) }))
    : [{ year: "_" }];
}
