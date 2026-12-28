"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { Button } from "@discontent/component-library/components/ui/button";
import { Textarea } from "@discontent/component-library/components/ui/textarea";
import {
  CLIP_READY,
  isClipMessage,
  readClip,
  readPastedClip,
  type Clip,
  type ClipReading,
} from "@/clip/message";
import { trimPage } from "@/clip/trimPage";
import { readerName, usableChoice } from "@/ai/AiModelChoice";
import type { PublicAiModels } from "recipe-editor/controller/llm/aiModels";
import type { ModelChoice } from "recipe-editor/controller/llm/modelChoice";
import { clipPageAction } from "./actions";

/** How long before a page that hasn't come is given another way in. */
const PATIENCE_MS = 6_000;

type State =
  /** Asked the tab that opened this one for its page. */
  | { at: "waiting" }
  /** No tab to ask, or it said nothing: the paste box. */
  | { at: "paste"; problem?: string }
  | { at: "reading"; host: string }
  /** No recipe data on the page: may a model read its words? */
  | {
      at: "ask";
      host: string;
      name?: string;
      missing?: "steps" | "ingredients";
    };

/**
 * The receiving end of the "Save recipe" bookmark. It takes one page, from
 * the window that opened it and no other, and only for an address on that
 * window's own site (`readClip`); trims it here (`trimPage`), so what the
 * site holds about the person never leaves this browser; and sends the rest
 * to the editor.
 */
export function ClipReceiver({
  aiModels,
  modelDefault,
}: {
  /** 61a: what reads a page with no recipe data, named on its button. */
  aiModels: PublicAiModels;
  modelDefault: ModelChoice;
}) {
  const reader = readerName(usableChoice(modelDefault, aiModels), aiModels);
  const router = useRouter();
  const pasteId = useId();
  const [state, setState] = useState<State>({ at: "waiting" });
  const taken = useRef(false);
  /* One page from the tab that opened this, however often it sends. */
  const heard = useRef(false);
  const trimmed = useRef<Clip | undefined>(undefined);

  const send = useCallback(
    async (clip: Clip, read?: "ai" | "plain") => {
      const host = new URL(clip.url).host;
      setState({ at: "reading", host });
      const formData = new FormData();
      formData.set("url", clip.url);
      formData.set("html", clip.html);
      if (read) formData.set("read", read);
      let answer: Awaited<ReturnType<typeof clipPageAction>>;
      try {
        answer = await clipPageAction(formData);
      } catch {
        answer = { message: "The editor didn't answer. Try again." };
      }
      if ("job" in answer) {
        router.replace(`/new-recipe?job=${encodeURIComponent(answer.job)}`);
      } else if ("video" in answer) {
        router.replace(
          `/new-recipe?import=${encodeURIComponent(answer.video)}`,
        );
      } else if ("ask" in answer) {
        setState({ at: "ask", host, ...answer.ask });
      } else {
        taken.current = false;
        setState({ at: "paste", problem: answer.message });
      }
    },
    [router],
  );

  const take = useCallback(
    (reading: ClipReading) => {
      if (taken.current) return;
      if (!reading.clip) {
        setState({ at: "paste", problem: reading.problem });
        return;
      }
      const { url, html } = reading.clip;
      const kept = trimPage(html);
      if (!kept) {
        setState({ at: "paste", problem: "That page is too big to read." });
        return;
      }
      taken.current = true;
      trimmed.current = { url, html: kept };
      void send(trimmed.current);
    },
    [send],
  );

  useEffect(() => {
    /* Framed, or opened by itself: nobody to ask. */
    const opener =
      window.top === window ? (window.opener as Window | null) : null;
    const hear = (event: MessageEvent) => {
      if (!opener || event.source !== opener) return;
      if (heard.current || !isClipMessage(event.data)) return;
      heard.current = true;
      take(readClip(event.data, event.origin));
    };
    window.addEventListener("message", hear);
    /* "*": who opened this isn't known yet, and the word says nothing. */
    opener?.postMessage({ kind: CLIP_READY }, "*");
    const patience = setTimeout(
      () => setState((now) => (now.at === "waiting" ? { at: "paste" } : now)),
      opener ? PATIENCE_MS : 0,
    );
    return () => {
      window.removeEventListener("message", hear);
      clearTimeout(patience);
    };
  }, [take]);

  return (
    <div
      className="flex flex-col gap-4 rounded-lg border border-border bg-card p-4 sm:px-5"
      data-testid="clip-receiver"
      data-state={state.at}
    >
      <p role="status" className="text-sm">
        {state.at === "waiting"
          ? "Waiting for the page…"
          : state.at === "reading"
            ? `Reading the page from ${state.host}…`
            : state.at === "ask"
              ? state.missing
                ? `The page from ${state.host} leaves the ${state.missing} out of its recipe data.`
                : `The page from ${state.host} has no recipe data of its own.`
              : (state.problem ??
                "No page came with this. If the site showed a “Copy this page” box, press it there, then paste here.")}
      </p>
      {state.at === "ask" ? (
        <>
          {state.name ? (
            <p className="font-display text-lg font-semibold">{state.name}</p>
          ) : null}
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              onClick={() => trimmed.current && send(trimmed.current, "ai")}
            >
              Read it with {reader ?? "AI"}
            </Button>
            <Button
              type="button"
              variant="outline"
              onClick={() => trimmed.current && send(trimmed.current, "plain")}
            >
              {state.missing
                ? `Without its ${state.missing}`
                : "Just its title and picture"}
            </Button>
          </div>
        </>
      ) : null}
      {state.at === "paste" ? (
        <div className="flex flex-col gap-1.5">
          <label htmlFor={pasteId} className="text-sm font-medium">
            Paste the copied page
          </label>
          <Textarea
            id={pasteId}
            rows={3}
            value=""
            /* A page is megabytes: read, never drawn in the box. */
            onPaste={(event) => {
              event.preventDefault();
              take(readPastedClip(event.clipboardData.getData("text")));
            }}
            onChange={(event) => take(readPastedClip(event.target.value))}
          />
        </div>
      ) : null}
    </div>
  );
}
