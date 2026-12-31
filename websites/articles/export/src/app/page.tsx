import { FrontPage } from "articles-website-common/components/FrontPage";
import { readArticles } from "articles-website-common/controller/articles";
import { bySubject } from "articles-website-common/controller/bySubject";
import { siteFromEnv } from "articles-website-common/controller/site";

export default async function Home() {
  const { sections } = bySubject(await readArticles());
  return <FrontPage site={siteFromEnv()} sections={sections} />;
}
