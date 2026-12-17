import Form from "next/form";
import Link from "next/link";
import { ArrowRightIcon, BotIcon } from "lucide-react";
import { AGENT_PROMPT_MAX } from "recipe-editor/controller/agent/follow";

/**
 * "Ask the curator" at the top of the editor's homepage (65f, Roger: "make
 * curator easier to get to since I use it a lot as an entry point"). One
 * line: what is typed opens `/curator` with the ask filled in, not started
 * — ⌘K's hand-off (44d, Ed6), through the same `?prompt=` (`curatorHref`).
 * A GET form, so it works before hydration and without JavaScript; empty,
 * it opens the curator as it is.
 *
 * "Waiting on you" links `/curator` itself, whose landing is that view
 * (65e). It carries no count: the count is `/api/agent/waiting`'s, which
 * reads every recent conversation's review — too heavy for every visit to
 * the homepage.
 *
 * Rendered by the editor's homepage for a signed-in owner with a model set
 * up (the curator page's own rule); never by the export.
 */
export function HomeCuratorAsk() {
  return (
    <section
      aria-labelledby="home-curator"
      data-testid="home-curator"
      className="flex max-w-[52rem] min-w-0 flex-row flex-wrap items-center gap-x-3 gap-y-1"
    >
      <h2 id="home-curator" className="sr-only">
        Curator
      </h2>
      {/* No prefetch: `/curator` is dynamic and reads the runs, and the
          homepage is where most visits start. */}
      <Form
        action="/curator"
        prefetch={false}
        className="flex h-12 min-w-[min(100%,18rem)] flex-1 flex-row items-center gap-2 rounded-xl border border-input bg-card pr-0.5 pl-3.5 shadow-xs transition-[color,box-shadow] focus-within:border-ring focus-within:ring-[3px] focus-within:ring-ring/50"
      >
        <BotIcon aria-hidden className="size-5 shrink-0 text-primary" />
        <label htmlFor="home-curator-ask" className="sr-only">
          Ask the curator
        </label>
        <input
          id="home-curator-ask"
          name="prompt"
          type="text"
          autoComplete="off"
          enterKeyHint="go"
          maxLength={AGENT_PROMPT_MAX}
          placeholder="Ask the curator: find, import or plan…"
          className="h-full w-full min-w-0 truncate bg-transparent text-base text-card-foreground outline-none placeholder:text-muted-foreground"
        />
        <button
          type="submit"
          aria-label="Open in the curator"
          title="Open in the curator (you start it there)"
          className="inline-flex size-11 shrink-0 items-center justify-center rounded-lg text-primary transition-colors hover:bg-accent hover:text-accent-foreground focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
        >
          <ArrowRightIcon aria-hidden className="size-5" />
        </button>
      </Form>
      <Link
        href="/curator"
        className="inline-flex min-h-11 shrink-0 items-center rounded-md px-1 text-sm font-medium text-primary underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
      >
        Waiting on you
      </Link>
    </section>
  );
}

export default HomeCuratorAsk;
