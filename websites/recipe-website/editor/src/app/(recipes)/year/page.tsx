import { redirect } from "next/navigation";
import { NoYears } from "recipe-website-common/components/YearReview";
import { yearHref } from "recipe-website-common/components/YearReview/shared";
import { readCurrentReviewYear } from "recipe-website-common/controller/data/readYearReview";
import { auth, redirectToLogin } from "@/auth";
import { readTimeZone } from "@/settings";

export const metadata = { title: "The year in the kitchen" };

/** `/year`: this year's look back, or in January the one just over. */
export default async function CurrentYearPage() {
  const session = await auth();
  if (!session?.user?.email) return redirectToLogin("/year");
  const year = await readCurrentReviewYear(await readTimeZone());
  if (year === undefined) return <NoYears />;
  redirect(yearHref(year));
}
