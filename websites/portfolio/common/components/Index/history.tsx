"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { getProjectUploadUrl } from "@discontent/projects-collection/controller/uploadUrl";
import type { ProjectIndexEntry } from "@discontent/projects-collection/controller/data/readIndex";
import { IndexRow } from "./index";
import { useIndexSearch } from "./SearchContext";

/**
 * **History**: the owner first, then their work in the order it happened.
 *
 * For a portfolio whose projects explain each other. The featured works run
 * oldest to newest, all the same size, with the tags they share said once above
 * them: that is the thread a reader is meant to follow. Everything else is
 * listed below, newest first, as the other postures list it.
 */
export function HistoryPosture({
  title,
  statement,
  intro,
  controls,
}: {
  /** The wordmark: whose portfolio this is. */
  title: string;
  statement?: string;
  /** Who the owner is and what they have done, rendered on the server. */
  intro?: ReactNode;
  /** The count line and the filter, shared with every posture. */
  controls: ReactNode;
}) {
  const { query, all, results } = useIndexSearch();
  const searching = query.trim() !== "";
  const { story, rest } = splitHistory(all);
  const shared = sharedTags(story);
  const rows = searching ? results : rest;

  return (
    <>
      <div className="bg-primary text-primary-foreground">
        <div className="mx-auto grid w-full max-w-5xl gap-x-12 gap-y-6 px-4 py-12 sm:px-6 sm:py-16 md:grid-cols-2">
          <div>
            <h1 className="font-display text-5xl font-bold leading-[1.02] tracking-tight text-balance sm:text-6xl">
              {title}
            </h1>
            {statement && (
              <p className="mt-5 text-xl leading-snug text-balance sm:text-2xl">
                {statement}
              </p>
            )}
          </div>
          {intro && (
            <div className="max-w-prose self-end leading-relaxed [&_a]:underline [&_a]:underline-offset-4 [&_a]:focus-visible:outline-2 [&_a]:focus-visible:outline-offset-2 [&_a]:focus-visible:outline-current [&_p+p]:mt-3">
              {intro}
            </div>
          )}
        </div>
      </div>

      <section
        aria-labelledby="work-title"
        className="mx-auto w-full max-w-5xl px-4 pt-12 pb-4 sm:px-6"
      >
        <h2
          id="work-title"
          className="mb-4 font-display text-3xl font-bold tracking-tight"
        >
          Work
        </h2>
        {controls}

        {!searching && shared.length > 0 && (
          <p className="mt-6 max-w-prose text-lg">
            What these have in common:{" "}
            <strong className="font-semibold">{listOf(shared)}</strong>.
          </p>
        )}

        <div data-testid="project-index">
          {!searching && story.length > 0 && (
            <ol className="mt-8">
              {story.map((project, index) => (
                <Chapter
                  key={project.slug}
                  project={project}
                  shared={shared}
                  last={index === story.length - 1}
                />
              ))}
            </ol>
          )}
          {!searching && story.length > 0 && rest.length > 0 && (
            <h3 className="mt-12 mb-2 font-display text-2xl font-bold tracking-tight">
              More work
            </h3>
          )}
          {rows.map((project) => (
            <IndexRow key={project.slug} project={project} query={query} />
          ))}
          {rows.length === 0 && (searching || story.length === 0) && (
            <p className="py-12 text-sm text-muted-foreground">
              {searching ? `Nothing matches “${query}”.` : "Nothing here yet."}
            </p>
          )}
        </div>
      </section>
    </>
  );
}

/** One work: when, what, and its picture, on a line that joins them all. */
function Chapter({
  project: { slug, name, date, summary, client, role, tags, image },
  shared,
  last,
}: {
  project: ProjectIndexEntry;
  shared: string[];
  last: boolean;
}) {
  const own = (tags ?? []).filter((tag) => !shared.includes(tag));
  return (
    <li
      className={`relative ml-1.5 border-l-2 pl-6 sm:pl-10 ${
        last ? "border-transparent" : "border-primary pb-12"
      }`}
    >
      <span
        aria-hidden
        className="absolute top-2 -left-[0.5625rem] size-4 rounded-[0.2rem] bg-primary"
      />
      <Link
        href={`/project/${slug}`}
        className="group grid gap-x-10 gap-y-5 focus-visible:outline-2 focus-visible:outline-offset-8 focus-visible:outline-ring md:grid-cols-2"
      >
        <span className="block">
          <span className="block font-semibold text-primary">
            <span data-testid="project-date" className="tabular-nums">
              {new Date(date).getUTCFullYear()}
            </span>
            {client && ` · ${client}`}
          </span>
          <span className="mt-1 block font-display text-3xl leading-tight font-bold tracking-tight underline-offset-4 group-hover:underline">
            {name}
          </span>
          {summary && (
            <span className="mt-3 block max-w-prose leading-relaxed">
              {summary}
            </span>
          )}
          {role && (
            <span className="mt-3 block text-sm text-muted-foreground">
              {role}
            </span>
          )}
          {own.length > 0 && (
            <span className="mt-4 flex flex-wrap gap-2 text-sm">
              {own.map((tag) => (
                <span
                  key={tag}
                  className="rounded-sm bg-secondary px-2 py-0.5 text-secondary-foreground"
                >
                  {tag}
                </span>
              ))}
            </span>
          )}
        </span>
        {image && (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={getProjectUploadUrl(slug, image)}
            alt=""
            loading="lazy"
            className="aspect-[3/2] w-full rounded-md border border-border bg-muted object-cover object-top"
          />
        )}
      </Link>
    </li>
  );
}

/**
 * The featured works oldest first, and the others as they came. With nothing
 * featured, every work is part of the story.
 */
export function splitHistory(all: ProjectIndexEntry[]): {
  story: ProjectIndexEntry[];
  rest: ProjectIndexEntry[];
} {
  const featured = all.filter((project) => project.featured);
  const story = featured.length > 0 ? featured : all;
  return {
    story: [...story].sort((a, b) => a.date - b.date),
    rest: featured.length > 0 ? all.filter((p) => !p.featured) : [],
  };
}

/** The tags every one of these works carries. One work shares with nobody. */
export function sharedTags(works: ProjectIndexEntry[]): string[] {
  if (works.length < 2) return [];
  const [first, ...others] = works;
  return (first.tags ?? []).filter((tag) =>
    others.every((work) => work.tags?.includes(tag)),
  );
}

function listOf(words: string[]): string {
  return words.length < 2
    ? words.join("")
    : `${words.slice(0, -1).join(", ")} and ${words[words.length - 1]}`;
}
