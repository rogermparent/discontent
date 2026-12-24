import { notFound } from "next/navigation";
import { getGroupBySlug } from "recipe-website-common/controller/data/readGroups";
import { readAllGroupIds } from "recipe-website-common/controller/data/readGroupPages";
import { groupContentConfig } from "recipe-website-common/controller/groupContentConfig";
import { groupsByDate } from "recipe-website-common/controller/groupPaginationConfig";
import { groupItems } from "recipe-website-common/controller/data/readGroupItem";
import {
  groupShareMetadata,
  movedShareMetadata,
} from "recipe-website-common/controller/data/readShareMetadata";
import { resolveGroupItems } from "recipe-website-common/controller/data/resolveGroupItems";
import GroupDetailPage from "recipe-website-common/components/GroupDetailPage";
import { secondaryInventory } from "recipe-website-common/controller/secondaryInventory";
import {
  formerSlugParams,
  staticSlugParams,
} from "../../../../staticSlugParams";
import { MovedPage } from "recipe-website-common/components/MovedPage";
import {
  allGroupFormerSlugs,
  currentGroupSlug,
} from "recipe-website-common/controller/data/readFormerSlugs";
import { PlanShoppingPanel } from "../../../../shopping/AddButtons";
import { shoppingSourcesFor } from "../../../../shopping/sources";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  try {
    const group = await getGroupBySlug({ slug });
    return await groupShareMetadata(slug, group);
  } catch (e) {
    if (e instanceof Error && "code" in e && e.code === "ENOENT") {
      /* A renamed group's old slug: a page that sends the reader on. */
      const moved = await currentGroupSlug(slug);
      if (moved) {
        const current = await groupItems.read(moved);
        return movedShareMetadata(
          current && (await groupShareMetadata(moved, current)),
        );
      }
      notFound();
    }
    throw e;
  }
}

export default async function GroupPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  let group;
  try {
    group = await getGroupBySlug({ slug });
  } catch (e) {
    if (e instanceof Error && "code" in e && e.code === "ENOENT") {
      const moved = await currentGroupSlug(slug);
      if (moved) return <MovedPage href={`/group/${moved}`} what="plan" />;
      notFound();
    }
    throw e;
  }

  /*
   * The same body as the editor's, minus the writes and the `force-dynamic` —
   * see `resolveGroupItems` for why the reads keep the group's order and why a
   * dangling item is rendered rather than skipped.
   */
  const items = await resolveGroupItems(group);
  /* From your shelf's second list: the house snapshot, only when the
   * operator shares it (U6) — as the export's /make and /drinks. */
  const house = await secondaryInventory();
  /* 66d2: the whole plan onto a list kept in this browser, baked at build. */
  const shoppingSources = await shoppingSourcesFor({ group: slug });

  return (
    <GroupDetailPage
      group={group}
      slug={slug}
      items={items}
      second={house ? { kind: "house", items: house.items } : undefined}
      shoppingPanel={
        <PlanShoppingPanel slug={slug} sources={shoppingSources} />
      }
    />
  );
}

/*
 * A keys-only walk of the sorted keyspace, not a read of the content index
 * (F7) — see `recipe/[slug]`.
 *
 * Never empty, for the reason `createPaginatedIndexRoute` and
 * `featured-recipe/[slug]` both document: `output: "export"` rejects a dynamic
 * route whose params come back empty — "Page … is missing
 * generateStaticParams()" is raised for an empty array, not just for a missing
 * function. A content directory with no groups is the ordinary state of every
 * site that has not made one, and without this the build fails outright rather
 * than emitting a site with no groups in it. The placeholder names no group,
 * and the route `notFound()`s it exactly as it would at runtime, so the export
 * writes a 404 body there. A missing index with groups on disk fails the
 * build instead (F30).
 */
export async function generateStaticParams() {
  const params = await staticSlugParams(
    readAllGroupIds,
    groupContentConfig,
    groupsByDate,
  );
  /* And a page at each former slug, which sends the reader on. */
  return [...params, ...(await formerSlugParams(allGroupFormerSlugs))];
}
