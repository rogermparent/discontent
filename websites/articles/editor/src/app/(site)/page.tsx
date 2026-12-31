import Link from "next/link";
import { Button } from "@discontent/component-library/components/ui/button";
import { FrontPage } from "articles-website-common/components/FrontPage";
import { readArticles } from "articles-website-common/controller/articles";
import { bySubject } from "articles-website-common/controller/bySubject";
import { signedIn } from "@/auth";
import { readSettings } from "../../../controller/settings";

/** The front page as readers get it, with the drafts above it. */
export default async function Home() {
  await signedIn("/");
  const drafts = await readArticles({ drafts: true });
  const { sections } = bySubject(await readArticles());
  return (
    <FrontPage site={await readSettings()} sections={sections}>
      <section
        aria-labelledby="drafts"
        className="mt-6 rounded-lg border border-border bg-card p-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="drafts" className="font-bold">
            Drafts, which only you see
          </h2>
          <Button asChild size="sm">
            <Link href="/new">New article</Link>
          </Button>
        </div>
        {drafts.length > 0 ? (
          <ul className="mt-2 list-disc pl-5">
            {drafts.map(({ slug, name, subject }) => (
              <li key={slug} className="py-1">
                <Link href={`/article/${slug}`} className="underline">
                  {name}
                </Link>
                {subject && ` (${subject})`}
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-2 text-muted-foreground">None right now.</p>
        )}
      </section>
    </FrontPage>
  );
}
