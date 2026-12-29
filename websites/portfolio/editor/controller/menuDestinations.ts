import type { MenuDestination } from "@discontent/menus-collection/controller/destinations";
import getPages from "@discontent/pages-collection/controller/data/readIndex";
import getProjects from "@discontent/projects-collection/controller/data/readIndex";
import { slugKey } from "@discontent/cms/util/slugKey";

/**
 * Every page of the site a menu can link to: the home page, the pages and
 * projects by name, and the tags. The public site has the same routes.
 */
export async function getMenuDestinations(): Promise<MenuDestination[]> {
  const [{ pages }, { projects }] = await Promise.all([
    getPages(),
    getProjects(),
  ]);
  const tags = new Map(
    projects
      .flatMap((project) => project.tags ?? [])
      .map((tag) => [slugKey(tag), tag]),
  );
  tags.delete("");
  const byName = (a: MenuDestination, b: MenuDestination) =>
    a.name.localeCompare(b.name);
  return [
    { href: "/", name: "Home page" },
    ...pages
      .map(({ slug, name }) => ({ href: `/${slug}`, name: name || slug }))
      .sort(byName),
    ...projects
      .map(({ slug, name }) => ({
        href: `/project/${slug}`,
        name: name || slug,
        kind: "Project",
      }))
      .sort(byName),
    { href: "/tags", name: "Tags" },
    ...[...tags]
      .map(([slug, tag]) => ({
        href: `/tags/${slug}`,
        name: tag,
        kind: "Tag",
      }))
      .sort(byName),
  ];
}
