import { Suspense } from "react";
import { SearchPageWrapper } from "recipe-website-common/components/SearchForm/SearchPageWrapper";
import type { SelectToGroup } from "recipe-website-common/components/SearchForm/SearchSelect";
import {
  PageMain,
  PageSection,
} from "recipe-website-common/components/PageLayout";
import { auth } from "@/auth";
import { SearchWithAsk } from "@/ask/SearchAsk";
import { askAvailable } from "recipe-editor/controller/ask/available";
import {
  addRecipesToGroup,
  createGroup,
} from "recipe-editor/controller/actions/groups";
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
      }
    : undefined;
  return (
    <PageMain>
      <PageSection grow>
        <Suspense fallback={<div>Loading...</div>}>
          {ask ? (
            <SearchWithAsk select={select} />
          ) : (
            <SearchPageWrapper select={select} />
          )}
        </Suspense>
      </PageSection>
    </PageMain>
  );
}
