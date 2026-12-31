"use client";

import { useMemo, useState } from "react";
import { proposeSlug } from "@discontent/cms/util/proposeSlug";
import { Page } from "../../controller/types";
import { PageFormState } from "../../controller/formState";
import createDefaultSlug from "../../controller/createSlug";
import { CheckboxInput } from "@discontent/component-library/components/Form/inputs/Checkbox";
import { DateTimeInput } from "@discontent/component-library/components/Form/inputs/DateTime";
import { TextInput } from "@discontent/component-library/components/Form/inputs/Text";
import { MarkdownInput } from "@discontent/component-library/components/Form/inputs/Markdown";
import { CiteControls } from "@discontent/component-library/components/Citations/CiteControls";
import { CitationPreview } from "@discontent/component-library/components/Citations/CitationPreview";
import { StaticImageProps } from "@discontent/next-static-image/src";
import { useCurrentTimezone } from "@discontent/cms/hooks/useCurrentTimezone";

export default function PageFields({
  page,
  slug,
  state,
  storedSlug,
}: {
  page?: Partial<Page>;
  slug?: string;
  state: PageFormState;
  defaultImage?: StaticImageProps;
  /**
   * The slug the page is saved under, on the edit page only (wave 2e): a
   * blank slug keeps it, so a cleared field shows it and says so.
   */
  storedSlug?: string;
}) {
  const { name, date, content, draft } = page || {};
  const [currentName, setCurrentName] = useState(name);
  const [slugText, setSlugText] = useState(slug ?? "");
  const keeps = Boolean(storedSlug) && !slugText.trim();
  const defaultSlug = useMemo(
    () => proposeSlug(createDefaultSlug({ name: currentName || "" })),
    [currentName],
  );

  const currentTimezone = useCurrentTimezone();

  return (
    <>
      <TextInput
        label="Name"
        name="name"
        id="page-form-name"
        defaultValue={name}
        onChange={(e) => setCurrentName(e.target.value)}
        errors={state.errors?.name}
      />
      <MarkdownInput
        label="Content"
        name="content"
        id="page-form-content"
        defaultValue={content}
        Controls={CiteControls}
        Preview={CitationPreview}
        errors={state.errors?.content}
      />
      <details className="py-1 my-1" open>
        <summary className="text-sm font-semibold">Advanced</summary>
        <div className="flex flex-col flex-nowrap">
          <TextInput
            label="Slug"
            name="slug"
            id="page-form-slug"
            defaultValue={slug}
            onChange={(e) => setSlugText(e.target.value)}
            placeholder={storedSlug || defaultSlug}
            describedBy={keeps ? "page-form-slug-hint" : undefined}
            errors={state.errors?.slug}
          />
          {keeps ? (
            <p
              id="page-form-slug-hint"
              className="text-sm text-muted-foreground"
              data-testid="slug-hint"
            >
              Leave blank to keep the current address; type a new slug to
              rename.
            </p>
          ) : null}
          <DateTimeInput
            label="Date (UTC)"
            name="date"
            id="page-form-date"
            date={date}
            currentTimezone={currentTimezone}
            errors={state.errors?.date}
          />
        </div>
      </details>
      <CheckboxInput
        label="Keep as a draft, which only you can see"
        name="draft"
        id="page-form-draft"
        defaultChecked={draft}
      />
    </>
  );
}
