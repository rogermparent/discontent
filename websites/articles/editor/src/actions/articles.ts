"use server";

import { createGenericActions } from "@discontent/cms/content/genericActions";
import type { EditorContentConfig } from "@discontent/cms/content/editorContentConfig";
import {
  keepOrProposeSlug,
  proposeSlug,
} from "@discontent/cms/util/proposeSlug";
import type {
  PageFormData,
  PageFormErrors,
} from "@discontent/pages-collection/controller/formState";
import type { ContentFormState } from "@discontent/cms/forms/formState";
import parsePageFormData, {
  type ParsedPageFormData,
} from "@discontent/pages-collection/controller/parseFormData";
import type { PageEntryKey } from "@discontent/pages-collection/controller/types";
import {
  articleContentConfig,
  orNull,
  readArticle,
  type Article,
} from "articles-website-common/controller/articles";
import { z } from "zod";
import { auth } from "@/auth";
import { moveCasesTo } from "../../controller/cases";

type ArticleFormData = PageFormData & Pick<Article, "subject" | "summary">;
export type ArticleFormState = ContentFormState<
  PageFormErrors,
  ArticleFormData
>;
type Parsed = ParsedPageFormData & Pick<Article, "subject" | "summary">;

const field = (form: FormData, name: string) =>
  String(form.get(name) ?? "").trim() || undefined;

const articleOf = (parsed: Parsed, date: number): Article => ({
  name: parsed.name,
  date,
  subject: parsed.subject,
  summary: parsed.summary,
  content: parsed.content,
  draft: parsed.draft || undefined,
});

const config: EditorContentConfig<
  Article,
  ReturnType<typeof articleContentConfig.buildIndexValue>,
  PageEntryKey,
  ArticleFormState,
  Parsed
> = {
  contentConfig: articleContentConfig,
  successConfig: { itemBasePath: "/article", listPaths: [] },
  deleteSuccessConfig: {
    itemBasePath: "/article",
    listPaths: [],
    redirectTo: () => "/",
  },
  parseFormData: (form) => {
    const parsed = parsePageFormData(form);
    return parsed.success
      ? {
          success: true,
          parsed: {
            ...parsed.data,
            subject: field(form, "subject"),
            summary: field(form, "summary"),
          },
        }
      : {
          success: false,
          state: {
            message: "This wasn't saved. See what is marked above.",
            errors: z.flattenError(parsed.error).fieldErrors,
            formData: {
              ...(Object.fromEntries(form) as Record<string, string>),
              date: undefined,
              draft: form.has("draft"),
            },
          },
        };
  },
  buildCreateData: async (parsed) => ({
    slug: proposeSlug(parsed.slug || parsed.name),
    data: articleOf(parsed, parsed.date || Date.now()),
  }),
  buildUpdateData: async (parsed, currentSlug, currentDate) => ({
    slug: keepOrProposeSlug(parsed.slug, currentSlug),
    data: articleOf(parsed, parsed.date || currentDate),
  }),
  buildCurrentIndexKey: (date, slug) => [date, slug],
  checkSlugConflict: async (slug) => (await orNull(readArticle(slug))) !== null,
  extractFormData: (parsed) => ({ ...parsed, date: parsed.date || undefined }),
  onRename: async ({ previousSlug, slug }) => {
    await moveCasesTo(previousSlug, slug);
    /* Nothing of the articles' own folder was written. */
    return [];
  },
  label: "article",
  authenticate: async () => (await auth())?.user.email ?? null,
};

const actions = createGenericActions(config);

export async function createArticle(
  state: ArticleFormState | null,
  form: FormData,
) {
  return actions.create(state, form);
}

export async function updateArticle(
  date: number,
  slug: string,
  state: ArticleFormState | null,
  form: FormData,
) {
  return actions.update(date, slug, state, form);
}

export async function deleteArticle(date: number, slug: string) {
  return actions.delete(date, slug);
}

export async function publishArticle(slug: string) {
  return actions.publish(slug);
}
