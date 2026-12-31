import { notFound } from "next/navigation";
import { getContentDirectory } from "@discontent/cms/fs/getContentDirectory";
import { auth, redirectToLogin } from "@/auth";
import { ShoppingRewind } from "@/shoppingRewind/ShoppingRewind";
import {
  PageMain,
  PageSection,
} from "recipe-website-common/components/PageLayout";
import {
  readShopping,
  readShoppingHistory,
} from "recipe-editor/controller/curation/shopping";
import { readGramsBank } from "recipe-editor/controller/curation/conversions";
import { NotFoundError } from "recipe-editor/controller/curation/errors";
import { putBackOnShoppingList } from "recipe-editor/controller/actions/shopping";
import { gramsBankOrSeed } from "recipe-website-common/controller/data/readGramsBank";
import { MAIN_SHOPPING_LIST } from "recipe-website-common/util/shoppingLists";

export const dynamic = "force-dynamic";

export const metadata = { title: "Rewind the shopping list" };

/**
 * `/shopping/rewind?list=<id>`: a shopping list as it was after any of its
 * changes, and lines put back from there (`docs/shopping-rewind.md`).
 */
export default async function ShoppingRewindPage({
  searchParams,
}: {
  searchParams: Promise<{ list?: string | string[] }>;
}) {
  const session = await auth();
  const { list: asked } = await searchParams;
  const named = typeof asked === "string" && asked.trim() ? asked : undefined;
  if (!session?.user?.email) {
    return redirectToLogin(
      `/shopping/rewind${named ? `?list=${encodeURIComponent(named)}` : ""}`,
    );
  }
  const ctx = {
    contentDirectory: getContentDirectory(),
    ...(named ? { shoppingList: named } : {}),
  };
  let shopping;
  try {
    shopping = await readShopping(ctx);
  } catch (error) {
    if (error instanceof NotFoundError) notFound();
    throw error;
  }
  const [timeline, grams] = await Promise.all([
    readShoppingHistory(ctx),
    readGramsBank(ctx).catch(gramsBankOrSeed),
  ]);
  const { items, settings, merges, layers, rules, list } = shopping;
  return (
    <PageMain>
      <PageSection maxWidth="none" grow>
        <ShoppingRewind
          key={list.id}
          list={{ id: list.id, name: list.name, archived: !!list.archived }}
          main={list.id === MAIN_SHOPPING_LIST}
          timeline={timeline}
          current={{ items, settings, merges, layers, rules, grams }}
          putBack={putBackOnShoppingList.bind(null, list.id)}
        />
      </PageSection>
    </PageMain>
  );
}
