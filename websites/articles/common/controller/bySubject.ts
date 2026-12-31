import type { ArticleEntry } from "./articles";

export interface SubjectSection {
  /** The heading's id, and what follows the `#` in a link to it. */
  id: string;
  subject: string;
  articles: ArticleEntry[];
}

/** "Boats", "boats" and " Boats " are one subject. */
export const sameSubject = (subject: string) =>
  subject.trim().replace(/\s+/g, " ").toLowerCase();

/** Where a subject is on the front page. */
export const subjectId = (subject: string) =>
  `subject-${encodeURIComponent(sameSubject(subject).replaceAll(" ", "-"))}`;

/**
 * The front page: articles under their subjects, in the order given (newest
 * first), the subject with the newest article on top. `about` is the pages
 * with no subject, by name.
 */
export function bySubject(articles: readonly ArticleEntry[]): {
  sections: SubjectSection[];
  about: ArticleEntry[];
} {
  const sections = new Map<string, SubjectSection>();
  const about: ArticleEntry[] = [];
  for (const article of articles) {
    const subject = article.subject?.trim();
    if (!subject) {
      about.push(article);
      continue;
    }
    const id = subjectId(subject);
    const section = sections.get(id) ?? { id, subject, articles: [] };
    section.articles.push(article);
    sections.set(id, section);
  }
  about.sort((a, b) => a.name.localeCompare(b.name));
  return { sections: [...sections.values()], about };
}
