import { Suspense } from "react";
import type { SelectToGroup } from "recipe-website-common/components/SearchForm/SearchSelect";
import {
  PageMain,
  PageSection,
} from "recipe-website-common/components/PageLayout";
import { auth } from "@/auth";
import { EditorSearch } from "@/ask/SearchAsk";
import { curatorSetup } from "recipe-editor/controller/agent/curator";
import { askAvailable } from "recipe-editor/controller/ask/available";
import {
  addRecipesToGroup,
  createGroup,
} from "recipe-editor/controller/actions/groups";
import {
  previewTagReread,
  saveTagReread,
} from "recipe-editor/controller/actions/rereadTags";
import { curationContextFor } from "recipe-editor/controller/apiContext";
import { readGroupChoices } from "recipe-editor/controller/curation/groups";

/**
 * The editor's `/search`: the export's page, and for a signed-in editor with
 * a model set up, an Ask toggle beside the field (43q).
 *
 * 65j: for a signed-in editor, Select — pick results and make a group of
 * them (the group form's own `createGroup`) or add them to one
 * (`addRecipesToGroup`). The groups are the recipe page's picker list; a
 * failed read offers none, and Make a group still works.
 *
 * 71d: and re-read the picks' tags, as the recipe page does for one.
 *
 * And compare the picks on `/curator`, with a model set up.
 *
 * 71a: the service worker keeps this page and its documents, so it also
 * searches with the editor out of reach, without Ask and Select.
 */
export default async function Search() {
  const session = await auth();
  const ask = !!session && askAvailable();
  const email = session?.user?.email;
  const select: SelectToGroup | undefined = email
    ? {
        groups:
          (await readGroupChoices(curationContextFor(email), "").catch(
            () => undefined,
          )) ?? [],
        create: createGroup,
        addMany: addRecipesToGroup,
        ...(curatorSetup() ? { compare: true as const } : {}),
        reread: { preview: previewTagReread, save: saveTagReread },
      }
    : undefined;
  return (
    <PageMain>
      <PageSection grow>
        <Suspense fallback={<div>Loading...</div>}>
          <EditorSearch ask={ask} select={select} />
        </Suspense>
      </PageSection>
    </PageMain>
  );
}
