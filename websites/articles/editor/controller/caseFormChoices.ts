import { readArticles } from "articles-website-common/controller/articles";
import { readSettings } from "./settings";
import { readSubjects } from "./subjects";

/** What the case form offers to pick from. */
export async function caseFormChoices() {
  const { evidence, statuses } = await readSettings();
  return {
    evidence,
    statuses,
    subjects: await readSubjects(),
    articles: [
      ...(await readArticles()),
      ...(await readArticles({ drafts: true })),
    ]
      .map(({ slug, name }) => ({ slug, name }))
      .sort((a, b) => a.name.localeCompare(b.name)),
  };
}
