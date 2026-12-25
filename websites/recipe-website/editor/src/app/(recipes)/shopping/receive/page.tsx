import { auth, redirectToLogin } from "@/auth";
import { RECEIVE_LIST_PATH } from "@/pwa/shareTarget";
import { ReceiveList } from "recipe-website-common/components/ShoppingPage/ReceiveList";
import {
  PageMain,
  PageSection,
} from "recipe-website-common/components/PageLayout";
import {
  addToShoppingList,
  createSavedShoppingList,
} from "recipe-editor/controller/actions/shopping";
import { curationContextFor } from "recipe-editor/controller/apiContext";
import { readShoppingLists } from "recipe-editor/controller/curation/shopping";

export const metadata = { title: "Add a shopping list" };

/**
 * The longest list carried through a sign-in: its address goes there encoded
 * once more, inside Node's 16 KiB for a request's headers.
 */
const LOGIN_MAX = 3000;

/**
 * A list sent into the app as a link (`docs/list-link.md`): its lines, to pick
 * from and put on a list here. Nothing is added until the button is pressed.
 */
export default async function ReceiveShoppingList({
  searchParams,
}: {
  searchParams: Promise<{ add?: string | string[] }>;
}) {
  const { add } = await searchParams;
  const hash = typeof add === "string" ? add : "";
  const email = (await auth())?.user?.email;
  if (!email) {
    const query = `?add=${encodeURIComponent(hash)}`;
    return redirectToLogin(
      hash && query.length <= LOGIN_MAX
        ? RECEIVE_LIST_PATH + query
        : RECEIVE_LIST_PATH,
    );
  }
  const lists = await readShoppingLists(curationContextFor(email)).catch(
    () => undefined,
  );
  return (
    <PageMain>
      <PageSection maxWidth="none" grow className="mx-auto max-w-2xl pb-12">
        <ReceiveList
          key={hash}
          hash={hash}
          add={addToShoppingList}
          createList={createSavedShoppingList}
          {...(lists ? { lists } : {})}
        />
      </PageSection>
    </PageMain>
  );
}
