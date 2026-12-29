"use client";

import UpdatePageFields from "@discontent/pages-collection/components/Form/Update";
import { useActionState } from "react";
import { Button } from "@discontent/component-library/components/Button";
import { Page } from "@discontent/pages-collection/controller/types";
import { PageFormState } from "@discontent/pages-collection/controller/formState";
import { BASE_VERSION_FIELD } from "@discontent/cms/forms/formState";
import { useBaseVersion } from "@discontent/cms/hooks/useBaseVersion";
import Link from "next/link";
import { NewerVersion } from "@/components/NewerVersion";
import { SaveFailure } from "@/components/SaveFailure";
import { updatePage } from "../../../../../../../controller/actions/pages";

export default function EditPageForm({
  page,
  slug,
  version,
}: {
  slug: string;
  page: Page;
  /** `contentVersion` of `page`: a save is refused over any other. */
  version: string;
}) {
  const initialState = { message: "", errors: {} } as PageFormState;
  // `update` is keyed on [date, slug] because that is the LMDB index key, so the
  // current date has to be bound alongside the current slug.
  const updateThisPage = updatePage.bind(null, page.date, slug);
  const [state, dispatch] = useActionState(updateThisPage, initialState);
  const baseVersion = useBaseVersion(version, state);

  // On a refused round-trip — a validation error, or an expired session hitting
  // the newly-required auth check — re-render the fields with what was typed
  // rather than with the stored record. The fields are uncontrolled, so this
  // only takes effect via the remount key below.
  const echoed = state.formData;
  return (
    <form
      id="page-form"
      className="w-full h-full flex flex-col grow"
      action={dispatch}
    >
      <input type="hidden" name={BASE_VERSION_FIELD} value={baseVersion} />
      <UpdatePageFields
        key={echoed ? `${state.changed?.version}-${state.message}` : undefined}
        page={
          echoed
            ? { name: echoed.name, content: echoed.content, date: echoed.date }
            : page
        }
        slug={echoed?.slug ?? slug}
        storedSlug={slug}
        state={state}
      />
      <div className="flex flex-row flex-nowrap my-1">
        <Button type="submit">Submit</Button>
      </div>
      <SaveFailure state={state} />
      {state.changed && <NewerVersion href={`/${state.changed.slug}`} />}
      <div>
        <Link href="/pages">Back to Pages</Link>
      </div>
    </form>
  );
}
