import Link from "next/link";
import { BotIcon } from "lucide-react";
import { WaitingCount } from "@/pwa/WaitingCount";

/**
 * "Waiting on you (N)" on the editor's homepage, at the date line's end
 * (66a). It was the second half of 65f's "Ask the curator" field; Roger
 * (2026-12-18): "The search ask toggle is enough ui for search bar, making
 * the second curator bar up top redundant", so the field went — the search
 * bar's Ask hands a curation ask to `/curator` (`HomeAsk`) — and this
 * stayed, small.
 *
 * It links `/curator?show=waiting`, that view (65e; since 66c `/curator`
 * itself opens on the ask); the count is the
 * icon badge's cheap one (65h, `WaitingCount`). 44 px tall for a thumb;
 * the date line's row takes that height (66a review: a negative margin
 * kept the line's own but laid the target over the heading below). Rendered for a signed-in owner with the curator set up; never by
 * the export.
 */
export function HomeWaitingLink() {
  return (
    <Link
      href="/curator?show=waiting"
      prefetch={false}
      data-testid="home-waiting"
      className="inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-md text-sm font-medium text-primary underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
    >
      <BotIcon aria-hidden className="size-4" />
      <span>
        Waiting on you
        <WaitingCount />
      </span>
    </Link>
  );
}

export default HomeWaitingLink;
