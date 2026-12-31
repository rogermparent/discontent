import Link from "next/link";
import { PageView } from "@discontent/pages-collection/components/View";
import type { Article } from "../controller/articles";
import { subjectId } from "../controller/bySubject";
import { isoDay, longDate } from "../controller/site";

/**
 * One article: the shared page view, so whatever that learns to show (sources,
 * say) shows here, with its subject and its day.
 */
export function ArticleView({
  article,
  showProblems,
}: {
  article: Article;
  /** For the editor: say which citations need putting right. */
  showProblems?: boolean;
}) {
  const { subject, date } = article;
  return (
    <article className="article">
      {subject && (
        <p className="text-sm text-muted-foreground">
          <Link href={`/#${subjectId(subject)}`} className="underline">
            {subject}
          </Link>
          {" · "}
          <time dateTime={isoDay(date)}>{longDate(date)}</time>
        </p>
      )}
      <PageView page={article} showProblems={showProblems} />
    </article>
  );
}
