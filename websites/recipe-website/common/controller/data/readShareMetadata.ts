import { basename, join } from "path";
import type { Metadata } from "next";
import { getContentDirectory } from "@discontent/cms/fs/getContentDirectory";
import { trackContentWrite } from "@discontent/cms/fs/writeGate";
import { getShareImage } from "@discontent/next-static-image/src/shareImage";
import { getSiteConfig } from "../../config/site";
import { absoluteUrl, siteAddress } from "../../config/siteAddress";
import {
  listShareText,
  recipeShareText,
  shareText,
} from "../../util/shareText";
import {
  getGroupUploadPath,
  getRecipeUploadPath,
  getTermUploadPath,
} from "../filesystemDirectories";
import type { Group, Recipe } from "../types";
import { readGroupPicture, type PictureRef } from "./readGroupPicture";
import { resolveGroupItems } from "./resolveGroupItems";
import type { TermPageData } from "../tagVocabulary";

/*
 * What a link to a page of the public site shows when it is shared: the Open
 * Graph tags chat apps and social sites read. The export's pages use these;
 * the editor's links are its owner's alone.
 */

const uploadPaths = {
  recipe: getRecipeUploadPath,
  group: getGroupUploadPath,
  "tag-term": getTermUploadPath,
};

/** The photo as the card's picture; none when its file can't be read. */
async function shareImage({ kind, slug, image }: PictureRef) {
  const contentDirectory = getContentDirectory();
  const srcPath = uploadPaths[kind](contentDirectory, slug, image);
  const src = `/uploads/${kind}/${slug}/uploads/${image}`;
  try {
    return await trackContentWrite(contentDirectory, `share image ${src}`, () =>
      getShareImage({
        srcPath,
        localOutputDirectory: join(contentDirectory, "transformed-images"),
        src,
      }),
    );
  } catch (error) {
    console.warn(
      `No share picture from "${basename(srcPath)}": ${
        error instanceof Error ? error.message : String(error)
      }`,
    );
    return undefined;
  }
}

/** The picture of a page that has none of its own: the site's icon. */
const iconImage = () => ({
  url: absoluteUrl("/icons/icon-512.png"),
  width: 512,
  height: 512,
});

/** What the public site says it is, to someone who was sent a link. */
export function publicSiteDescription(): string {
  return (
    process.env.NEXT_PUBLIC_SITE_DESCRIPTION ||
    "Recipes, meal plans and holiday menus."
  );
}

/**
 * Every page's tags unless it sets its own. No title or description, so Next
 * fills in the page's. The picture and the address need the site's own
 * address, so without one there are none (`config/siteAddress.ts`).
 */
export function siteShareMetadata(): Metadata {
  return {
    openGraph: {
      type: "website",
      siteName: getSiteConfig().title,
      ...(siteAddress() ? { images: [iconImage()] } : {}),
    },
    twitter: { card: "summary" },
  };
}

/** One page's title, description and preview. */
export async function pageShareMetadata({
  title,
  description,
  path,
  picture,
  type = "website",
}: {
  title: string;
  description?: string;
  /** The page's address on the site: what a search engine should list. */
  path: string;
  picture?: PictureRef;
  type?: "website" | "article";
}): Promise<Metadata> {
  const known = siteAddress() !== undefined;
  const photo = known && picture ? await shareImage(picture) : undefined;
  const url = absoluteUrl(encodeURI(path));
  const { openGraph } = siteShareMetadata();
  return {
    title,
    ...(description ? { description } : {}),
    ...(known ? { alternates: { canonical: url } } : {}),
    openGraph: {
      ...openGraph,
      type,
      title,
      ...(description ? { description } : {}),
      ...(known ? { url } : {}),
      ...(photo
        ? {
            images: [
              {
                url: absoluteUrl(photo.src),
                width: photo.width,
                height: photo.height,
                type: "image/jpeg",
                alt: `Photo of ${title}`,
              },
            ],
          }
        : {}),
    },
    twitter: { card: photo ? "summary_large_image" : "summary" },
  };
}

/**
 * The page at a renamed item's old address: a link sent before the rename
 * still shows the item. `MovedPage` writes the canonical link itself.
 */
export function movedShareMetadata(current: Metadata | null): Metadata {
  return {
    ...current,
    title: "Moved",
    alternates: undefined,
    robots: { index: false },
  };
}

export function recipeShareMetadata(slug: string, recipe: Recipe) {
  return pageShareMetadata({
    title: recipe.name || slug,
    description: recipeShareText(recipe),
    path: `/recipe/${slug}`,
    type: "article",
    picture: recipe.image
      ? { kind: "recipe", slug, image: recipe.image }
      : undefined,
  });
}

export async function groupShareMetadata(slug: string, group: Group) {
  const [items, picture] = await Promise.all([
    resolveGroupItems(group),
    readGroupPicture({ slug, image: group.image, items: group.items }),
  ]);
  const names = new Set(
    items.flatMap(({ recipe }) => (recipe ? [recipe.name] : [])),
  );
  return pageShareMetadata({
    title: group.name || slug,
    description: shareText(group.description) || listShareText([...names]),
    path: `/group/${slug}`,
    picture,
  });
}

/** A term's page, or a holiday's (`base`): its record, else its recipes. */
export async function termShareMetadata(
  term: Pick<TermPageData, "slug" | "label" | "description" | "image"> & {
    recipes: { slug: string; name: string; image?: string }[];
    recipeCount: number;
    groups?: { slug: string }[];
  },
  base: "/tags" | "/holidays" = "/tags",
) {
  const { slug, label, recipes } = term;
  const pictured = recipes.find(({ image }) => image);
  /* A term only plans carry borrows the first plan's picture. */
  const plan = term.groups?.[0]?.slug;
  const picture: PictureRef | undefined = term.image
    ? { kind: "tag-term", slug, image: term.image }
    : pictured
      ? { kind: "recipe", slug: pictured.slug, image: pictured.image! }
      : plan
        ? await readGroupPicture({ slug: plan })
        : undefined;
  return pageShareMetadata({
    title: label,
    description:
      shareText(term.description) ||
      listShareText(
        recipes.map(({ name }) => name),
        term.recipeCount,
      ),
    path: `${base}/${slug}`,
    picture,
  });
}
