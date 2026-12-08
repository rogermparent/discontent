"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useId, useMemo, useState, useTransition } from "react";
import { Button } from "@discontent/component-library/components/ui/button";
import { Textarea } from "@discontent/component-library/components/ui/textarea";
import type { PublicAiModels } from "recipe-editor/controller/llm/aiModels";
import type { LlmMode } from "recipe-editor/controller/llm/mode";
import type { ModelChoice } from "recipe-editor/controller/llm/modelChoice";
import { linkLabel } from "recipe-editor/controller/linkBatchWords";
import {
  PASTED_LINKS_MAX,
  extractLinks,
} from "recipe-website-common/util/pastedLinks";
import { AiModelChoice, usableChoice } from "@/ai/AiModelChoice";
import { checkLinksAction, startLinkBatchAction } from "./actions";

/** How long the typing settles before "already here" is asked. */
const CHECK_DELAY_MS = 400;

const LLM_CHOICES: { value: LlmMode; label: string; note: string }[] = [
  {
    value: "auto",
    label: "Only pages without recipe data",
    note: "a page with its own recipe data is read as it is",
  },
  {
    value: "force",
    label: "Every page",
    note: "the model re-reads each one, so each waits for you",
  },
  {
    value: "off",
    label: "Never",
    note: "a page without recipe data waits for you to fill in",
  },
];

/**
 * 62m: "Several links" — a paste box for links (one per line, or any text
 * with links in it), the count and the ones already here before anything
 * starts, the model and when it reads, then **Import N links**: a batch on
 * the server, followed on its own page (`/import/batch/<id>`), which goes
 * on with the page closed.
 */
export function LinkBatchStart({
  aiModels,
  modelDefault,
  compact = false,
}: {
  aiModels?: PublicAiModels;
  modelDefault?: ModelChoice;
  /** Inside the new-recipe form's Start from: no heading of its own. */
  compact?: boolean;
}) {
  const router = useRouter();
  const id = useId();
  const [text, setText] = useState("");
  const [modelChoice, setModelChoice] = useState<ModelChoice>(() =>
    aiModels ? usableChoice(modelDefault, aiModels) : "auto",
  );
  const [llm, setLlm] = useState<LlmMode>("auto");
  const [checked, setChecked] = useState<{
    key: string;
    existing: Record<string, string>;
    warnings?: string[];
  }>();
  const [error, setError] = useState<string>();
  const [starting, startTransition] = useTransition();

  const pasted = useMemo(() => extractLinks(text), [text]);
  const key = pasted.links.join("\n");
  const existing = checked?.key === key ? checked.existing : {};
  const fresh = pasted.links.filter((url) => !existing[url]);
  const anyModel =
    !!aiModels && (aiModels.local.available || aiModels.claude.available);

  /* "Already here", asked once the typing settles. */
  useEffect(() => {
    /* `key` is the links, joined: the same links ask once. */
    if (!key) return;
    let current = true;
    const timer = setTimeout(() => {
      void checkLinksAction(key.split("\n")).then((answer) => {
        if (!current) return;
        setChecked(
          "error" in answer ? { key, existing: {} } : { key, ...answer },
        );
      });
    }, CHECK_DELAY_MS);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [key]);

  const start = () => {
    setError(undefined);
    startTransition(async () => {
      const answer = await startLinkBatchAction({
        links: pasted.links,
        ...(anyModel ? { model: modelChoice, llm } : { llm: "off" }),
      });
      if ("error" in answer) {
        setError(answer.error.message);
        return;
      }
      router.push(`/import/batch/${answer.id}`);
    });
  };

  const countWords = [
    `${pasted.links.length} link${pasted.links.length === 1 ? "" : "s"}`,
    Object.keys(existing).length
      ? `${Object.keys(existing).length} already here`
      : undefined,
    pasted.duplicates ? `${pasted.duplicates} repeated, left out` : undefined,
    pasted.over
      ? `${pasted.over} over ${PASTED_LINKS_MAX}, left out`
      : undefined,
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <div className="flex flex-col gap-3" data-testid="link-batch-start">
      <div className="flex flex-col gap-1.5">
        <label htmlFor={`${id}-links`} className="text-sm font-medium">
          {compact ? "Links to import" : "Links"}
        </label>
        <Textarea
          id={`${id}-links`}
          value={text}
          onChange={(event) => setText(event.target.value)}
          aria-describedby={`${id}-links-help ${id}-links-count`}
          placeholder={"https://…\nhttps://…"}
          rows={6}
          className="font-mono text-sm"
          spellCheck={false}
        />
        <p id={`${id}-links-help`} className="text-xs text-muted-foreground">
          One per line, or paste any text with links in it — each page once, at
          most {PASTED_LINKS_MAX}. They import one after another on the server,
          one site at a time, and go on if you leave the page.
        </p>
        <p
          id={`${id}-links-count`}
          className="text-sm"
          data-testid="link-batch-count"
          aria-live="polite"
        >
          {pasted.links.length ? countWords : "No links yet."}
        </p>
      </div>

      {pasted.links.length ? (
        <ol
          className="flex max-h-64 flex-col gap-1 overflow-y-auto rounded-md border border-border bg-muted/40 p-2 text-sm"
          data-testid="link-batch-preview"
          aria-label="The links, in order"
        >
          {pasted.links.map((url, index) => (
            <li
              key={url}
              className="flex min-w-0 flex-wrap items-baseline gap-x-2"
            >
              <span className="font-mono text-xs text-muted-foreground">
                {index + 1}.
              </span>
              <span className="min-w-0 break-all">{linkLabel(url)}</span>
              {existing[url] ? (
                <span className="text-xs text-muted-foreground">
                  already here as{" "}
                  <Link href={`/recipe/${existing[url]}`} className="underline">
                    {existing[url]}
                  </Link>
                </span>
              ) : null}
            </li>
          ))}
        </ol>
      ) : null}
      {checked?.key === key && checked.warnings?.length ? (
        <p className="text-xs text-muted-foreground">
          {checked.warnings.join(" ")}
        </p>
      ) : null}

      {anyModel && aiModels ? (
        <>
          <AiModelChoice
            models={aiModels}
            value={modelChoice}
            onChange={setModelChoice}
            legend="Read with"
            testId="link-batch-model"
            hint="A page a model reads waits for you to check before it is saved."
          />
          <fieldset className="my-1 flex flex-col gap-1 text-sm">
            <legend className="mb-1 font-medium">Read with the model</legend>
            {LLM_CHOICES.map((choice) => (
              <label key={choice.value} className="flex items-baseline gap-2">
                <input
                  type="radio"
                  name={`${id}-llm`}
                  value={choice.value}
                  checked={llm === choice.value}
                  onChange={() => setLlm(choice.value)}
                  className="accent-primary"
                />
                <span>
                  {choice.label}{" "}
                  <span className="text-muted-foreground">— {choice.note}</span>
                </span>
              </label>
            ))}
          </fieldset>
        </>
      ) : null}

      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <Button
          type="button"
          onClick={start}
          disabled={starting || fresh.length === 0}
          className="h-11 px-4.5"
        >
          {fresh.length === 0 && pasted.links.length > 0
            ? "Nothing new to import"
            : `Import ${fresh.length} link${fresh.length === 1 ? "" : "s"}`}
        </Button>
        {starting ? (
          <span role="status" className="text-sm text-muted-foreground">
            Starting…
          </span>
        ) : null}
      </div>
      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  );
}
