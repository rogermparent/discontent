import { notFound } from "next/navigation";
import { getPublishedPage } from "@discontent/pages-collection/controller/data/read";
import getPages from "@discontent/pages-collection/controller/data/readIndex";
import { pageShareMetadata } from "recipe-website-common/controller/data/readShareMetadata";
import { shareText } from "recipe-website-common/util/shareText";
import RenderedPage from "recipe-website-common/components/RenderedPage";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string[] }>;
}) {
  const { slug: slugSegments } = await params;
  const slug = slugSegments.join("/");
  const page = await getPublishedPage(slug).catch(() => undefined);
  if (!page) return { title: slug };
  return pageShareMetadata({
    title: page.name || slug,
    description: shareText(page.content),
    path: `/${slug}`,
  });
}

export default async function Page({
  params,
}: {
  params: Promise<{ slug: string[] }>;
}) {
  const { slug: slugSegments } = await params;
  const slug = slugSegments.join("/");
  if (!slug || slug === "/") {
    return null;
  }
  let page;
  try {
    page = await getPublishedPage(slug);
  } catch (e) {
    if (e instanceof Error && "code" in e && e.code === "ENOENT") {
      notFound();
    }
    throw e;
  }

  return <RenderedPage page={page} />;
}

export async function generateStaticParams() {
  const { pages } = await getPages();
  if (!pages?.length) {
    return [{ slug: ["/"] }];
  }
  return pages.map(({ slug }) => ({ slug: slug.split("/") }));
}
