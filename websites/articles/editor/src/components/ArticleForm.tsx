"use client";

import { useActionState } from "react";
import { BASE_VERSION_FIELD } from "@discontent/cms/forms/formState";
import { useBaseVersion } from "@discontent/cms/hooks/useBaseVersion";
import { TextInput } from "@discontent/component-library/components/Form/inputs/Text";
import { SubmitButton } from "@discontent/component-library/components/SubmitButton";
import PageForm from "@discontent/pages-collection/components/Form";
import type { Article } from "articles-website-common/controller/articles";
import type { ArticleFormState } from "@/actions/articles";
import { Said } from "./Said";
import { SubjectInput } from "./SubjectInput";

/** The shared page form, with an article's two fields above it. */
export function ArticleForm({
  save,
  article,
  slug,
  version = "",
  subjects,
}: {
  save: (
    state: ArticleFormState | null,
    form: FormData,
  ) => Promise<ArticleFormState>;
  article: Partial<Article>;
  /** The address it has, when it has one. */
  slug?: string;
  version?: string;
  subjects: string[];
}) {
  const [state, action] = useActionState<ArticleFormState, FormData>(save, {
    message: "",
  });
  const baseVersion = useBaseVersion(version, state);
  /* A refused save shows what was typed, not what is stored. */
  const typed = state.formData;
  const shown = typed ?? article;
  return (
    <form action={action} className="space-y-4">
      <input type="hidden" name={BASE_VERSION_FIELD} value={baseVersion} />
      <div
        key={typed ? JSON.stringify(typed) + baseVersion : "stored"}
        className="space-y-4"
      >
        <SubjectInput
          subject={shown.subject}
          subjects={subjects}
          hint="Articles are grouped by this. Without one it is a page about the site, linked at the foot of every page."
        />
        <TextInput
          label="Summary, a line or two for the front page"
          name="summary"
          defaultValue={shown.summary}
        />
        <PageForm
          page={shown}
          slug={typed?.slug ?? slug}
          storedSlug={slug}
          state={state}
        />
      </div>
      <Said
        message={
          state.changed
            ? `${state.message} Save again to keep yours instead.`
            : state.message
        }
      />
      <SubmitButton pendingChildren="Saving…">Save</SubmitButton>
    </form>
  );
}
