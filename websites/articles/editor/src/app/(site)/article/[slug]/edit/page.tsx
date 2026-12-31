import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { contentVersion } from "@discontent/cms/content/contentVersion";
import {
  orNull,
  readArticle,
} from "articles-website-common/controller/articles";
import { signedIn } from "@/auth";
import { updateArticle } from "@/actions/articles";
import { ArticleForm } from "@/components/ArticleForm";
import { readSubjects } from "../../../../../../controller/subjects";

export const metadata: Metadata = { title: "Edit an article" };

export default async function EditArticlePage({
  params,
}: PageProps<"/article/[slug]/edit">) {
  const { slug } = await params;
  await signedIn(`/article/${slug}/edit`);
  const article = await orNull(readArticle(slug));
  if (!article) notFound();
  return (
    <>
      <h1 className="mb-4 font-display text-3xl font-bold">
        Edit “{article.name}”
      </h1>
      <ArticleForm
        save={updateArticle.bind(null, article.date, slug)}
        article={article}
        slug={slug}
        version={contentVersion(article)}
        subjects={await readSubjects()}
      />
    </>
  );
}
