"use client";

import { usePathname } from "next/navigation";
import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { Button } from "@discontent/component-library/components/ui/button";
import { awayPageOf } from "recipe-website-common/components/LibraryPages/pages";
import { Drawing } from "recipe-website-common/components/LibraryPages/recipeAndPlan";
import { AwayView } from "recipe-website-common/components/LibraryPages/views";
import { TagLabelsProvider } from "recipe-website-common/context/TagLabelsContext";
import type { LibrarySource } from "recipe-website-common/library/library";
import { useEditorBack } from "../pwa/editorBack";
import { markKeptCopy } from "../pwa/offlineState";
import { isOutbox } from "../pwa/shareTarget";
import { timersRunning } from "../pwa/timersRunning";
import {
  askPublicSite,
  newerPages,
  readKeptLibrary,
  type KeptLibrary,
} from "./library";
import { AwayExtras } from "./AwayExtras";
import { BookPageView } from "./BookPages";
import { MINE_KEPT, readKeptMine, type Mine } from "./mine";
import { OutboxAway } from "./OutboxAway";
import { bookPageOf, editorDrawsHere } from "./pages";

/** "Dec 24, 2026, 12:29 PM", in the reader's own way. */
function when(at: number): string {
  return new Date(at).toLocaleString(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  });
}

const COPY: Record<LibrarySource, string> = {
  editor: "the copy on this device, from",
  site: "your public site’s copy, from",
};

/** Which copy is on screen, how old it is, and the way back. */
function AwayBar({ kept, back }: { kept?: KeptLibrary; back: boolean }) {
  return (
    <div
      role="status"
      data-testid="away-bar"
      data-source={kept?.source}
      className="border-b border-border bg-secondary px-4 py-2 text-sm text-secondary-foreground print:hidden"
    >
      <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-3 gap-y-1">
        {back ? (
          <>
            <span className="min-w-0 flex-1">The editor is back.</span>
            <Button
              type="button"
              size="sm"
              className="min-h-11"
              onClick={() => window.location.reload()}
            >
              Show its page
            </Button>
          </>
        ) : (
          <span className="min-w-0 flex-1">
            The editor is out of reach.{" "}
            {kept && (
              <>
                This is {COPY[kept.source]}{" "}
                <time dateTime={new Date(kept.asOf).toISOString()}>
                  {when(kept.asOf)}
                </time>
                . You can read and cook from it; editing waits.
              </>
            )}
          </span>
        )}
      </div>
    </div>
  );
}

/** Plain left click on a link of this app, or undefined. */
function linkOf(event: MouseEvent): URL | undefined {
  if (event.defaultPrevented || event.button !== 0) return undefined;
  if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) {
    return undefined;
  }
  const anchor = (event.target as Element | null)?.closest?.("a[href]");
  if (!(anchor instanceof HTMLAnchorElement)) return undefined;
  if (anchor.target && anchor.target !== "_self") return undefined;
  if (anchor.hasAttribute("download")) return undefined;
  const url = new URL(anchor.href);
  return url.origin === window.location.origin ? url : undefined;
}

/** Nothing open, running or being typed that a reload would close. */
function atRest(): boolean {
  if (timersRunning()) return false;
  if (document.querySelector('[role="dialog"], [aria-modal="true"]')) {
    return false;
  }
  const focused = document.activeElement;
  return !(
    focused instanceof HTMLInputElement ||
    focused instanceof HTMLTextAreaElement
  );
}

const never = () => () => undefined;

/**
 * 72a: the app with the editor out of reach. The worker answers a page's
 * address with this one document (`/away`), and it draws that page from the
 * library: the one on this device at once, then the public site's if that is
 * newer. A link to another page it can draw changes the page here, with no
 * load; any other link loads as ever and the worker answers it.
 *
 * When the editor answers again the bar offers its page, and the app goes to
 * it by itself when it comes back into view with nothing open.
 */
export function AwayApp() {
  /* The server renders this for no address in particular. */
  const here = useSyncExternalStore(
    never,
    () => true,
    () => false,
  );
  const pathname = usePathname();
  const [kept, setKept] = useState<KeptLibrary>();
  const [mine, setMine] = useState<Mine>();
  const [state, setState] = useState<"opening" | "asking" | "done">("opening");
  const newer = useRef<string[]>([]);
  const back = useEditorBack(true);
  const labels = useMemo(
    () =>
      kept &&
      Object.fromEntries(
        Object.entries(kept.library.tree).map(([slug, { label }]) => [
          slug,
          label,
        ]),
      ),
    [kept],
  );
  const waiting = here && isOutbox(pathname);
  const book = here ? bookPageOf(pathname) : undefined;
  const page = here ? awayPageOf(pathname) : undefined;

  /* The write controls and ⌘K's Ask go quiet, as on a kept copy (64c). */
  useEffect(() => {
    markKeptCopy(true);
    return () => markKeptCopy(false);
  }, []);

  useEffect(() => {
    let left = false;
    const read = async () => {
      const [library, pages, own] = await Promise.all([
        readKeptLibrary(),
        newerPages(),
        readKeptMine(),
      ]);
      if (left) return;
      setMine(own);
      newer.current = pages;
      if (library) setKept(library);
    };
    void (async () => {
      await read();
      if (left) return;
      setState("asking");
      if ((await askPublicSite()) === "newer" && !left) await read();
      if (!left) setState("done");
    })();
    return () => {
      left = true;
    };
  }, []);

  /* What waited has gone: the worker has the owner's own as it is now. */
  useEffect(() => {
    const container = navigator.serviceWorker;
    const onMessage = (event: MessageEvent) => {
      if ((event.data as { type?: string } | null)?.type !== MINE_KEPT) return;
      void readKeptMine().then((own) => own && setMine(own));
    };
    container?.addEventListener("message", onMessage);
    return () => container?.removeEventListener("message", onMessage);
  }, []);

  /* A link drawn here: the address moves, and the page follows it. In place
   * as the page is drawn, so not even the first click misses it. */
  useLayoutEffect(() => {
    if (back || !kept) return;
    const onClick = (event: MouseEvent) => {
      const url = linkOf(event);
      if (!url) return;
      if (
        !isOutbox(url.pathname) &&
        !editorDrawsHere(url.pathname, newer.current)
      ) {
        return;
      }
      if (
        url.hash &&
        url.pathname === window.location.pathname &&
        url.search === window.location.search
      ) {
        return; /* A place on this page: the browser's. */
      }
      /* Next's `<Link>` leaves a click alone once it is cancelled. */
      event.preventDefault();
      window.history.pushState(null, "", url.pathname + url.search + url.hash);
      window.scrollTo(0, 0);
    };
    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
  }, [back, kept]);

  /* Back home, and nothing in the way: the editor's own page. */
  useEffect(() => {
    if (!back) return;
    const onLook = () => {
      if (document.visibilityState === "visible" && atRest()) {
        window.location.reload();
      }
    };
    document.addEventListener("visibilitychange", onLook);
    return () => document.removeEventListener("visibilitychange", onLook);
  }, [back]);

  if (!here) return <Drawing />;
  if (!page && !book && !waiting) {
    /* Opened by its own address, not in another page's place. */
    return (
      <Drawing>
        {/* A full load: the worker answers it with what it has. */}
        {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
        <a className="underline" href="/">
          Home
        </a>
      </Drawing>
    );
  }
  return (
    <>
      <AwayBar kept={kept} back={back} />
      {waiting ? (
        <OutboxAway />
      ) : kept ? (
        /* The kept document's own names may be older than the library's. */
        <TagLabelsProvider labels={labels}>
          <AwayExtras library={kept.library} mine={mine}>
            {book ? (
              <BookPageView
                key={pathname}
                library={kept.library}
                mine={mine}
                page={book}
              />
            ) : page ? (
              <AwayView key={pathname} library={kept.library} page={page} />
            ) : null}
          </AwayExtras>
        </TagLabelsProvider>
      ) : (
        <Drawing>
          {state === "done"
            ? "This page isn’t on this device, and your public site isn’t answering either. It opens when the editor is back."
            : state === "asking"
              ? "Getting your recipes from your public site…"
              : undefined}
        </Drawing>
      )}
    </>
  );
}
