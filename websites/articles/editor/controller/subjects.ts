import { readArticles } from "articles-website-common/controller/articles";
import { sameSubject } from "articles-website-common/controller/bySubject";
import { readCases } from "./cases";

/** The subjects in use, to pick from where one is typed. */
export async function readSubjects(): Promise<string[]> {
  const { cases } = await readCases();
  const used = [
    ...(await readArticles()),
    ...(await readArticles({ drafts: true })),
    ...cases,
  ];
  const subjects = new Map<string, string>();
  for (const { subject } of used) {
    if (subject && !subjects.has(sameSubject(subject))) {
      subjects.set(sameSubject(subject), subject);
    }
  }
  return [...subjects.values()].sort((a, b) => a.localeCompare(b));
}
