import type { Metadata } from "next";
import { signedIn } from "@/auth";
import { createArticle } from "@/actions/articles";
import { ArticleForm } from "@/components/ArticleForm";
import { readSubjects } from "../../../../controller/subjects";

export const metadata: Metadata = { title: "New article" };

export default async function NewArticlePage() {
  await signedIn("/new");
  return (
    <>
      <h1 className="mb-4 font-display text-3xl font-bold">New article</h1>
      {/* A draft until its box is unticked: nothing goes out by surprise. */}
      <ArticleForm
        save={createArticle}
        article={{ draft: true }}
        subjects={await readSubjects()}
      />
    </>
  );
}
