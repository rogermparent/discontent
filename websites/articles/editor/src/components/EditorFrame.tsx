import Link from "next/link";
import type { ReactNode } from "react";
import { Button } from "@discontent/component-library/components/ui/button";
import { SiteFrame } from "articles-website-common/components/SiteFrame";
import { readArticles } from "articles-website-common/controller/articles";
import { bySubject } from "articles-website-common/controller/bySubject";
import { auth } from "@/auth";
import { signOutAction } from "@/actions/site";
import { readSettings } from "../../controller/settings";

const LINKS = [
  { href: "/", name: "Articles" },
  { href: "/cases", name: "Cases" },
  { href: "/settings", name: "Settings" },
  { href: "/build", name: "Build" },
];

/** The public site's own frame, with the editor's links at the top. */
export async function EditorFrame({
  wide,
  children,
}: {
  wide?: boolean;
  children: ReactNode;
}) {
  /* The page itself sends them to sign in; there is nothing around it. */
  if (!(await auth())) return children;
  const { about } = bySubject(await readArticles());
  return (
    <SiteFrame
      site={await readSettings()}
      about={wide ? [] : about}
      wide={wide}
      nav={
        <nav
          aria-label="Editor"
          className="flex flex-wrap items-center gap-x-4"
        >
          {LINKS.map(({ href, name }) => (
            <Link key={href} href={href} className="py-1 underline">
              {name}
            </Link>
          ))}
          <form action={signOutAction}>
            <Button
              type="submit"
              variant="link"
              className="h-auto px-0 py-1 text-base font-normal text-inherit underline"
            >
              Sign out
            </Button>
          </form>
        </nav>
      }
    >
      {children}
    </SiteFrame>
  );
}
