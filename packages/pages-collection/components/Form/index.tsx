import { Page } from "../../controller/types";
import { PageFormState } from "../../controller/formState";
import PageFields from "./fields";

export default function PageForm({
  page,
  slug,
  state,
  storedSlug,
}: {
  page?: Partial<Page>;
  slug?: string;
  state: PageFormState;
  /** The slug the page is saved under, on the edit page only (wave 2e). */
  storedSlug?: string;
}) {
  return (
    <PageFields page={page} slug={slug} state={state} storedSlug={storedSlug} />
  );
}
