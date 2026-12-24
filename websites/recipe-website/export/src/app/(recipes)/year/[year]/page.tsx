import {
  exportYearRoute,
  generateExportYearStaticParams,
  generateYearMetadata,
} from "recipe-website-common/components/YearReview/routes";

/**
 * `/year/<year>` on the public site, only when the owner turned it on before
 * the build (`SITE_YEAR_PAGES`); otherwise no year has a page.
 */
export default exportYearRoute;

export const generateMetadata = generateYearMetadata;
export const generateStaticParams = generateExportYearStaticParams;
