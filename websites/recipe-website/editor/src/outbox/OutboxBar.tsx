"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { XIcon } from "lucide-react";
import { Button } from "@discontent/component-library/components/ui/button";
import { OUTBOX_PATH } from "../pwa/shareTarget";
import { useOutbox, type Outbox } from "./OutboxProvider";
import { countText } from "./words";

/** What the bar says, or nothing. */
export function barText({
  waiting,
  news,
  status,
  signedIn,
}: Pick<Outbox, "waiting" | "news" | "status" | "signedIn">):
  string | undefined {
  const stuck = waiting.filter(({ why }) => why).length;
  const going = waiting.length - stuck;
  const count = countText(going);
  if (going > 0) {
    if (!signedIn || status === "signin") {
      return `${count} waiting. Sign in to send ${going === 1 ? "it" : "them"}.`;
    }
    if (status === "sending") return `Sending ${count}…`;
    if (status === "owner") {
      return `${count} waiting. ${going === 1 ? "It was" : "They were"} made by another account.`;
    }
    return `${count} waiting. ${going === 1 ? "It goes" : "They go"} when you’re home.`;
  }
  if (stuck > 0) {
    return `${countText(stuck)} couldn’t be made. ${stuck === 1 ? "It’s" : "They’re"} still here.`;
  }
  return news > 0 ? `${countText(news)} sent.` : undefined;
}

/**
 * "3 changes waiting. They go when you're home." over every page while this
 * device holds changes, and what came of them once they have gone. It can be
 * put away until the count moves. The registrar's stack holds it, so it never
 * covers "Saved copy from" or "New version".
 */
export function OutboxBar() {
  const outbox = useOutbox();
  const pathname = usePathname();
  const [away, setAway] = useState<string>();
  const text = outbox && barText(outbox);
  const shown = text !== undefined && pathname !== OUTBOX_PATH && text !== away;
  const toSignIn = outbox && !outbox.signedIn;
  return (
    <div role="status" data-testid="outbox-region">
      {shown ? (
        <p
          data-testid="outbox-bar"
          className="pointer-events-auto flex items-center gap-1 rounded-lg border border-border bg-card py-1 pr-1 pl-4 text-sm shadow-lg"
        >
          <span className="flex-1">{text}</span>
          <Button asChild size="sm" variant="ghost" className="min-h-11">
            {toSignIn ? (
              <Link
                href={`/login?redirectTo=${encodeURIComponent(OUTBOX_PATH)}`}
              >
                Sign in
              </Link>
            ) : (
              <Link href={OUTBOX_PATH}>See</Link>
            )}
          </Button>
          <Button
            type="button"
            size="sm"
            variant="ghost"
            className="min-h-11 min-w-11"
            aria-label="Dismiss"
            onClick={() => {
              setAway(text);
              if (outbox && outbox.waiting.length === 0) outbox.seen();
            }}
          >
            <XIcon aria-hidden="true" />
          </Button>
        </p>
      ) : null}
    </div>
  );
}
