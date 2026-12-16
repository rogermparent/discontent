"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { BotIcon } from "lucide-react";
import { cn } from "@discontent/component-library/lib/utils";

/**
 * The masthead's way to the curator (65f, Roger: "make curator easier to
 * get to since I use it a lot as an entry point"): an icon link named
 * "Curator", in the top bar at every width — beside the search icon on a
 * phone, where the destinations sit in the tab bar and the sheet — so the
 * installed app reaches it in one tap. The root layout passes it for a
 * signed-in owner with a model set up, the rule the footer's link and the
 * page itself follow (`/curator` is a 404 without one). The glyph is ⌘K's
 * for the curator (`CURATOR_DESTINATION`).
 *
 * `HeaderNav` renders it twice (the desktop row and the phone's), one
 * hidden: it holds no state. 44 px square on a phone, as the phone's other
 * icons are; from `md` 36 px with a 16 px glyph, as the desktop row's
 * search field and Appearance button are. (65f review: at 44 px in the
 * 56 px masthead its edge came within 6 px of the page below, and a small
 * control scrolled up under the sticky masthead — the edit form's markdown
 * "Source" toggle — failed axe's target spacing against it.)
 */
export function CuratorNavLink() {
  const pathname = usePathname();
  const here = pathname === "/curator";
  return (
    <Link
      href="/curator"
      title="Curator"
      aria-current={here ? "page" : undefined}
      data-testid="masthead-curator"
      className={cn(
        "inline-flex size-11 shrink-0 items-center md:size-9 justify-center rounded-md transition-colors hover:bg-accent hover:text-primary focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50",
        "aria-[current=page]:bg-accent aria-[current=page]:text-accent-foreground",
      )}
    >
      <BotIcon aria-hidden className="size-5 md:size-4" />
      <span className="sr-only">Curator</span>
    </Link>
  );
}

export default CuratorNavLink;
