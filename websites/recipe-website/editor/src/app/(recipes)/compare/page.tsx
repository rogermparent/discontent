import { auth } from "@/auth";
import { curatorSetup } from "recipe-editor/controller/agent/curator";
import { ComparePage } from "recipe-website-common/components/ComparePage";
import {
  PageMain,
  PageSection,
} from "recipe-website-common/components/PageLayout";
import { readCompareSides } from "recipe-website-common/controller/data/readCompareSides";
import {
  COMPARE_PARAM,
  compareSlugs,
} from "recipe-website-common/util/compareRecipes";

export const metadata = { title: "Compare recipes" };

/** Two to four recipes side by side, as public as the recipes are. */
export default async function Compare({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [{ [COMPARE_PARAM]: asked }, session] = await Promise.all([
    searchParams,
    auth(),
  ]);
  return (
    <PageMain>
      <PageSection maxWidth="none" grow className="mx-auto max-w-6xl pb-12">
        <ComparePage
          read={await readCompareSides(compareSlugs(asked))}
          canFold={Boolean(session?.user)}
          canExplain={Boolean(session?.user) && Boolean(curatorSetup())}
        />
      </PageSection>
    </PageMain>
  );
}
