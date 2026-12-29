import { cache } from "react";
import { BookletPages } from "recipe-website-common/components/Booklet";
import { GroupImage } from "recipe-website-common/components/GroupImage";
import {
  PageMain,
  PageSection,
} from "recipe-website-common/components/PageLayout";
import { RecipeImage } from "recipe-website-common/components/RecipeImage";
import { groupItems } from "recipe-website-common/controller/data/readGroupItem";
import { recipeItems } from "recipe-website-common/controller/data/readRecipeItem";
import { bookletSize, buildBooklet } from "recipe-website-common/util/booklet";
import { groupMovedOrNotFound } from "../../../formerSlugRedirect";

export const dynamic = "force-dynamic";

type Search = Record<string, string | string[] | undefined>;

interface Props {
  params: Promise<{ slug: string }>;
  searchParams: Promise<Search>;
}

/** The group, or its renamed address, or a 404. */
const readGroup = cache(async (slug: string, search: string) => {
  const group = await groupItems.read(slug);
  if (group) return group;
  return groupMovedOrNotFound(slug, {
    suffix: "/book",
    search: Object.fromEntries(new URLSearchParams(search)),
  });
});

async function read({ params, searchParams }: Props) {
  const { slug } = await params;
  const { size } = await searchParams;
  const asked = typeof size === "string" ? size : undefined;
  const group = await readGroup(
    slug,
    asked ? new URLSearchParams({ size: asked }).toString() : "",
  );
  return { slug, group, size: bookletSize(asked) };
}

/* The browser offers the title as the PDF's name. */
export async function generateMetadata(props: Props) {
  const { group } = await read(props);
  return { title: `${group.name} cookbook` };
}

/** The photo's sizes the recipe page already makes, loaded at once to print. */
const PHOTO = {
  width: 580,
  height: 450,
  sizes: "(min-width: 40rem) 20rem, 40vw",
  loading: "eager",
  className: "booklet-photo",
} as const;

/** `/group/<slug>/book`: the plan or collection, to print (`?size=half|card`). */
export default async function BookPage(props: Props) {
  const { slug, group, size } = await read(props);
  const booklet = await buildBooklet(
    group,
    slug,
    { group: groupItems.read, recipe: recipeItems.read },
    size,
  );
  const first = booklet.recipes.find(({ image }) => image);
  const cover = group.image ? (
    <GroupImage
      {...PHOTO}
      slug={slug}
      image={group.image}
      alt=""
      className=""
    />
  ) : first ? (
    <RecipeImage
      {...PHOTO}
      slug={first.slug}
      image={first.image!}
      alt=""
      className=""
    />
  ) : undefined;
  return (
    <PageMain>
      <PageSection maxWidth="none" grow className="print:p-0">
        <BookletPages
          booklet={booklet}
          size={size}
          href={`/group/${encodeURIComponent(slug)}`}
          cover={cover}
          photo={({ slug: recipe, image, name }) =>
            image && (
              <RecipeImage
                {...PHOTO}
                slug={recipe}
                image={image}
                alt={`Photo of ${name}`}
              />
            )
          }
        />
      </PageSection>
    </PageMain>
  );
}
