import type { ContentTypeConfig } from "@discontent/cms/content/types";
import { z } from "zod";

/** A blog post, saved as `content/posts/data/<slug>/post.json`. */
export interface Post {
  title: string;
  /** Markdown. */
  body: string;
  date: number;
}

/** What the front page lists without opening each post. */
export interface PostIndexValue {
  title: string;
  date: number;
  opening: string;
}

export type PostIndexKey = [number, string];

/** The post's first paragraph, without its Markdown marks. */
function openingOf(body: string): string {
  return body
    .trim()
    .split(/\n\s*\n/)[0]
    .replace(/[*_`#>]/g, "");
}

/** All the engine needs to store, list and commit this site's posts. */
export const postConfig: ContentTypeConfig<Post, PostIndexValue, PostIndexKey> =
  {
    contentType: "posts",
    dataDirectory: "posts/data",
    indexDirectory: "posts/index",
    dataFilename: "post.json",
    buildIndexValue: ({ title, date, body }) => ({
      title,
      date,
      opening: openingOf(body),
    }),
    buildIndexKey: (slug, { date }) => [date, slug],
  };

export const postForm = z.object({
  title: z.string().trim().min(1),
  body: z.string().trim().min(1),
});
