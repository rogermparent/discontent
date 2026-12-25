import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import Markdown from "@discontent/component-library/components/Markdown";
import getProjects from "@discontent/projects-collection/controller/data/readIndex";
import { getSiteConfig, getSitePosture, type Posture } from "../../config/site";
import { IndexSearchProvider } from "./SearchContext";
import { PostureShell } from "./PostureShell";

/**
 * The homepage.
 *
 * Outside the History posture there is no hero band above the index, no stat tiles and no gradient — the
 * thesis is that a portfolio's most characteristic artifact is the list of what
 * you made, so the homepage *is* that list.
 *
 * Which shape that list takes is the *posture*, read from SITE_LAYOUT and baked
 * into the export. Same components, same data, same search — different order and
 * weight, so one template serves a developer, a designer and a job-seeker.
 *
 * The full array is read here, on the server, and handed to the provider as a
 * prop rather than fetched. That is what makes search work before hydration and
 * degrade to a complete, readable list with JavaScript disabled.
 */
export async function generateMetadata(): Promise<Metadata> {
  const { title, description } = getSiteConfig();
  // Absolute: the root layout's template would name the site twice here.
  return { title: { absolute: title }, description };
}

/** A link in the introduction, opened in place: it is the site's own voice. */
function IntroLink({
  href,
  children,
}: {
  href?: string;
  children?: ReactNode;
}) {
  return href ? <Link href={href}>{children}</Link> : <>{children}</>;
}

/**
 * The settings are overridable so the *editor* can render what the owner has
 * just saved. The export app passes neither and falls back to the
 * baked `SITE_LAYOUT` / `NEXT_PUBLIC_SITE_STATEMENT`, which is what a published
 * site should read — but without the override, changing the posture in settings
 * would appear to do nothing until the next build.
 */
export async function IndexPage({
  posture: postureOverride,
  title: titleOverride,
  statement: statementOverride,
  intro: introOverride,
}: {
  posture?: Posture;
  title?: string;
  statement?: string;
  intro?: string;
} = {}) {
  const { projects } = await getProjects();
  const config = getSiteConfig();
  const intro = introOverride ?? config.intro;
  const posture = postureOverride ?? getSitePosture();

  return (
    <IndexSearchProvider projects={projects}>
      <PostureShell
        posture={posture}
        title={titleOverride ?? config.title}
        statement={statementOverride ?? config.statement}
        intro={
          intro && (
            <Markdown className="" components={{ a: { component: IntroLink } }}>
              {intro}
            </Markdown>
          )
        }
      />
    </IndexSearchProvider>
  );
}

export default IndexPage;
