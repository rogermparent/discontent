"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import Form from "next/form";
import { SearchIcon } from "lucide-react";
import { Button } from "@discontent/component-library/components/ui/button";
import { Input } from "@discontent/component-library/components/ui/input";
import { PageHeading, PageMain, PageSection } from "../PageLayout";

/**
 * The way back from a page that isn't there or didn't load: what happened, a
 * search, Recipes and Home. Every such screen in both apps is this one
 * (`NotFoundScreen`, `ErrorScreen`, `CrashScreen`).
 *
 * `alone` is for the screen that stands in for the whole app: nothing of the
 * app is left around it to follow a link, so its links and its search are the
 * browser's own, and each is a fresh start.
 */
export function WayBack({
  title,
  children,
  search = "",
  action,
  alone = false,
  testId,
}: {
  title: string;
  /** What happened, in a sentence or two. */
  children: ReactNode;
  /** Words to start the search field with. */
  search?: string;
  /** The first button: Try again. */
  action?: ReactNode;
  alone?: boolean;
  testId: string;
}) {
  const field = (
    <>
      <label htmlFor="way-back-search" className="sr-only">
        Search recipes
      </label>
      <Input
        /* The words can arrive after the first paint (`NotFoundScreen`). */
        key={search}
        id="way-back-search"
        name="q"
        type="search"
        autoComplete="off"
        enterKeyHint="search"
        placeholder="Search recipes"
        defaultValue={search}
        className="h-11 bg-card"
      />
      <Button type="submit" className="h-11">
        <SearchIcon aria-hidden className="size-4" />
        Search
      </Button>
    </>
  );
  const row = "flex gap-2";
  return (
    <PageMain>
      <PageSection maxWidth="xl" grow>
        <div className="flex flex-col gap-5 py-4 sm:py-10" data-testid={testId}>
          <div>
            <PageHeading as={alone ? "h1" : "h2"} className="mb-2">
              {title}
            </PageHeading>
            <div className="flex flex-col gap-2 text-muted-foreground">
              {children}
            </div>
          </div>
          {action}
          {alone ? (
            <form action="/search" role="search" className={row}>
              {field}
            </form>
          ) : (
            <Form action="/search" role="search" className={row}>
              {field}
            </Form>
          )}
          <nav aria-label="Ways back" className="flex flex-wrap gap-2">
            {WAYS.map(({ href, name }) => (
              <Button
                key={href}
                asChild
                variant="outline"
                className="h-11 grow sm:grow-0"
              >
                {alone ? (
                  <a href={href}>{name}</a>
                ) : (
                  <Link href={href}>{name}</Link>
                )}
              </Button>
            ))}
          </nav>
        </div>
      </PageSection>
    </PageMain>
  );
}

const WAYS = [
  { href: "/recipes", name: "Recipes" },
  { href: "/", name: "Home" },
];
