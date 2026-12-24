import { groupMovedOrNotFound } from "../../../formerSlugRedirect";
import { readHolidayChoices } from "recipe-website-common/controller/data/readHolidays";
import { readTagPicker } from "recipe-website-common/controller/data/readTermPage";
import { getGroupBySlug } from "recipe-website-common/controller/data/readGroups";
import { getTransformedGroupImageProps } from "recipe-website-common/components/GroupImage";
import EditGroupForm from "./form";
import {
  PageMain,
  PageSection,
} from "recipe-website-common/components/PageLayout";
import { auth, redirectToLogin } from "@/auth";
import { contentVersion } from "@discontent/cms/content/contentVersion";

export const dynamic = "force-dynamic";

export default async function EditGroupPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { slug } = await params;

  const user = await auth();
  if (!user) {
    return redirectToLogin(`/group/${slug}/edit`);
  }

  let group;
  try {
    group = await getGroupBySlug({ slug });
  } catch (e) {
    if (e instanceof Error && "code" in e && e.code === "ENOENT") {
      return groupMovedOrNotFound(slug, {
        suffix: "/edit",
        search: await searchParams,
      });
    }
    throw e;
  }

  /*
   * Transformed here rather than in the form: `GroupFields` is a client
   * component and the transform writes files. The same three lines the recipe
   * edit page has, with the group's uploads path behind them.
   */
  const defaultImage = group.image
    ? await getTransformedGroupImageProps({
        slug,
        image: group.image,
        alt: "Group image",
        width: 580,
        height: 450,
        className: "object-cover aspect-ratio-[16/10] h-96",
        sizes: "100vw",
      })
    : undefined;

  const [tagPicker, holidays] = await Promise.all([
    readTagPicker(),
    readHolidayChoices().catch(() => []),
  ]);

  return (
    <PageMain>
      <PageSection maxWidth="xl" grow>
        <EditGroupForm
          group={group}
          slug={slug}
          version={contentVersion(group)}
          defaultImage={defaultImage}
          tagPicker={tagPicker}
          holidays={holidays}
        />
      </PageSection>
    </PageMain>
  );
}
