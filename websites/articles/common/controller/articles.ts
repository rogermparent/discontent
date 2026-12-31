import { publishedOnly } from "@discontent/cms/content/drafts";
import type { ContentTypeConfig } from "@discontent/cms/content/types";
import getPageBySlug from "@discontent/pages-collection/controller/data/read";
import getPages from "@discontent/pages-collection/controller/data/readIndex";
import { pageContentConfig } from "@discontent/pages-collection/controller/pageContentConfig";
import type {
  Page,
  PageEntryKey,
} from "@discontent/pages-collection/controller/types";

/**
 * An article is a page of `@discontent/pages-collection` with two more
 * fields. One with no subject is a page about the site (About, Corrections),
 * linked at the foot of every page instead of on the front one.
 */
export interface Article extends Page {
  subject?: string;
  /** A line or two under its name on the front page. */
  summary?: string;
}

type ArticleEntryValue = Pick<Article, "name" | "subject" | "summary">;

export interface ArticleEntry extends ArticleEntryValue {
  slug: string;
  date: number;
}

export const articleContentConfig: ContentTypeConfig<
  Article,
  ArticleEntryValue,
  PageEntryKey
> = {
  ...pageContentConfig,
  buildIndexValue: ({ name, subject, summary }) => ({ name, subject, summary }),
};

/** What is published, newest first; `drafts` for those in its place. */
export async function readArticles(
  options: { drafts?: boolean } = {},
): Promise<ArticleEntry[]> {
  return (await getPages(options)).pages;
}

/** One article, a draft too: for the editor. */
export const readArticle = (slug: string): Promise<Article> =>
  getPageBySlug(slug);

/** The same for the public site, where a draft is as unknown as no article. */
export const readPublishedArticle = async (slug: string): Promise<Article> =>
  publishedOnly(articleContentConfig, await readArticle(slug));

/** `null` in place of the error a missing article gives. */
export async function orNull<T>(reading: Promise<T>): Promise<T | null> {
  try {
    return await reading;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
}
