import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ArticleView } from "articles-website-common/components/ArticleView";
import {
  orNull,
  readArticles,
  readPublishedArticle,
} from "articles-website-common/controller/articles";

type Params = { params: Promise<{ slug: string }> };

/* A build with no page to make here fails, so before the first article there
   is one that answers "not found". */
const NOTHING_YET = "none";

export async function generateStaticParams() {
  const articles = await readArticles();
  return articles.length > 0
    ? articles.map(({ slug }) => ({ slug }))
    : [{ slug: NOTHING_YET }];
}

const read = async ({ params }: Params) =>
  orNull(readPublishedArticle((await params).slug));

export async function generateMetadata(props: Params): Promise<Metadata> {
  const article = await read(props);
  return { title: article?.name, description: article?.summary };
}

export default async function ArticlePage(props: Params) {
  const article = await read(props);
  if (!article) notFound();
  return <ArticleView article={article} />;
}
