import {
  generateYearMetadata,
  yearRoute,
} from "recipe-website-common/components/YearReview/routes";
import {
  parseYear,
  yearHref,
} from "recipe-website-common/components/YearReview/shared";
import { auth, redirectToLogin } from "@/auth";
import { readTimeZone } from "@/settings";

/**
 * `/year/<year>`: a look back at one year of the book, for whoever is signed
 * in. The public site has its own switch (Export › Year pages).
 */
export default async function YearPage(props: {
  params: Promise<{ year: string }>;
}) {
  const session = await auth();
  if (!session?.user?.email) {
    const year = parseYear((await props.params).year);
    return redirectToLogin(year === undefined ? "/year" : yearHref(year));
  }
  return yearRoute(props, await readTimeZone());
}

export const generateMetadata = generateYearMetadata;
