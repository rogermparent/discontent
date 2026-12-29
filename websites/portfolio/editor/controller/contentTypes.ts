/**
 * Every content type this site owns, in one list. Portfolio's half of the
 * registry recipe's `contentTypes.ts` documents — see that file for why it is
 * its own module and why it lives in the editor package.
 *
 * The derived-path ignore list written when a history is started
 * (`controller/history.ts`) comes from here, as recipe's does.
 */
import type { AnyContentTypeConfig } from "@discontent/cms/content/types";
import { pageContentConfig } from "@discontent/pages-collection/controller/pageContentConfig";
import { projectContentConfig } from "@discontent/projects-collection/controller/projectContentConfig";

export const portfolioContentTypes: AnyContentTypeConfig[] = [
  projectContentConfig,
  pageContentConfig,
];

export default portfolioContentTypes;
