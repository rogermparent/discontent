import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ConfirmDeleteButton } from "@discontent/component-library/components/ConfirmDelete";
import { DraftNotice } from "@discontent/component-library/components/DraftNotice";
import { Button } from "@discontent/component-library/components/ui/button";
import { ArticleView } from "articles-website-common/components/ArticleView";
import {
  orNull,
  readArticle,
} from "articles-website-common/controller/articles";
import { signedIn } from "@/auth";
import { deleteArticle, publishArticle } from "@/actions/articles";
import { articleProblems } from "../../../../../controller/checkArticle";

export async function generateMetadata({
  params,
}: PageProps<"/article/[slug]">): Promise<Metadata> {
  const { slug } = await params;
  await signedIn(`/article/${slug}`);
  return { title: (await orNull(readArticle(slug)))?.name };
}

export default async function ArticlePage({
  params,
}: PageProps<"/article/[slug]">) {
  const { slug } = await params;
  await signedIn(`/article/${slug}`);
  const article = await orNull(readArticle(slug));
  if (!article) notFound();
  const problems = articleProblems(article.content);
  return (
    <>
      {article.draft && (
        <DraftNotice publish={publishArticle.bind(null, slug)} />
      )}
      {problems.length > 0 && (
        <div className="mb-6 rounded-lg border border-border bg-card p-4">
          <p className="font-bold">Hard to follow with a screen reader:</p>
          <ul className="mt-1 list-disc pl-5">
            {problems.map((problem) => (
              <li key={problem}>{problem}</li>
            ))}
          </ul>
        </div>
      )}
      <ArticleView article={article} showProblems />
      <div className="mt-10 flex gap-3 border-t border-border pt-4 print:hidden">
        <Button asChild size="sm" variant="secondary">
          <Link href={`/article/${slug}/edit`}>Edit</Link>
        </Button>
        <form
          id="delete-article"
          action={deleteArticle.bind(null, article.date, slug)}
        />
        <ConfirmDeleteButton formId="delete-article" itemLabel="article" />
      </div>
    </>
  );
}
