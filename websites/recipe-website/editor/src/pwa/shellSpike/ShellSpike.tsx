"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useSyncExternalStore } from "react";
import {
  currentEntry,
  ensureShell,
  getSnapshot,
  savePageState,
  subscribe,
  switchTab,
  takeRestore,
} from "./spikeShell";

const PAGES = ["a", "b", "c"];

/**
 * 70a spike: one page of the prototype (`/test-shell/<page>`, TEST_MODE
 * only). Links between three pages, a note field kept per history entry,
 * a tall body for scroll, and the shell's state as JSON for the spec.
 */
export function ShellSpike({ page }: { page: string }) {
  const router = useRouter();
  const note = useRef<HTMLInputElement>(null);
  const snapshot = useSyncExternalStore(subscribe, getSnapshot, () => null);

  useEffect(() => {
    ensureShell((url, { replace }) =>
      replace ? router.replace(url) : router.push(url),
    );
    /* The page's own state is its entry's (70c's hook, in small). */
    if (note.current) {
      note.current.value = String(currentEntry()?.state?.note ?? "");
    }
    /* A traversed or resumed entry: its scroll comes back too. */
    const entry = takeRestore();
    if (typeof entry?.scrollY === "number") {
      const y = entry.scrollY;
      requestAnimationFrame(() => window.scrollTo(0, y));
    }
  }, [router, page]);

  return (
    <main className="mx-auto max-w-2xl p-6" data-testid="shell-spike">
      <h1 className="text-2xl font-semibold" data-testid="shell-page">
        Shell spike: page {page}
      </h1>
      {/* Fixed, so a click never scrolls the page (the spec measures
          scroll per entry; Playwright scrolls a target into view). */}
      <div
        className="bg-background fixed right-4 bottom-4 z-50 max-w-md rounded border p-3 shadow"
        data-testid="shell-controls"
      >
        <nav className="my-4 flex gap-4" aria-label="Spike pages">
          {PAGES.map((p) => (
            <Link key={p} href={`/test-shell/${p}`} data-testid={`link-${p}`}>
              Page {p}
            </Link>
          ))}
          <a href="/test-shell/c" target="_blank" data-testid="link-blank">
            Page c (_blank)
          </a>
          <a href="/test-shell/a" data-testid="link-plain-a">
            Page a (plain anchor)
          </a>
        </nav>
        <div className="my-4 flex gap-2">
          <button
            type="button"
            data-testid="replace-q"
            onClick={() => router.replace(`/test-shell/${page}?q=1`)}
          >
            Replace with ?q=1
          </button>
          <button
            type="button"
            data-testid="refresh"
            onClick={() => router.refresh()}
          >
            Refresh
          </button>
        </div>
        <label className="my-4 block">
          Note (kept per history entry){" "}
          <input
            ref={note}
            data-testid="shell-note"
            className="border px-2"
            onInput={(event) =>
              savePageState({ note: event.currentTarget.value })
            }
          />
        </label>
        <ul className="my-4 flex flex-wrap gap-2" aria-label="Spike tabs">
          {snapshot?.tabs.map((tab) => (
            <li key={tab.id}>
              <button
                type="button"
                data-testid={`tab-${tab.id}`}
                aria-current={tab.id === snapshot.active ? "page" : undefined}
                onClick={() => switchTab(tab.id)}
              >
                {tab.url}
                {tab.background ? " (background)" : ""}
              </button>
            </li>
          ))}
        </ul>
      </div>
      <pre data-testid="shell-status" className="text-xs whitespace-pre-wrap">
        {snapshot ? JSON.stringify(snapshot) : "{}"}
      </pre>
      {/* Tall, so the page scrolls and per-entry scroll can be seen. */}
      <div style={{ height: "3000px" }} aria-hidden />
      <p data-testid="shell-bottom">Bottom of page {page}</p>
    </main>
  );
}
