"use client";

import { useId, useRef, useState, type KeyboardEvent } from "react";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { Label } from "../ui/label";
import {
  DefaultControls,
  type MarkdownControlsProps,
} from "../Form/inputs/Markdown/common";
import { readSources, webAddress, type Source } from "./sources";
import {
  EMPTY_SOURCE,
  gapBefore,
  markPlace,
  newKey,
  sourceText,
  type SourceDraft,
} from "./write";

type TextArea = MarkdownControlsProps["textArea"];

/**
 * Writes into the field as typing does, so Undo takes it back and the form
 * hears of it (`execCommand` is deprecated and still the only way to).
 */
function insertAt(textArea: NonNullable<TextArea>, at: number, text: string) {
  textArea.focus();
  textArea.setSelectionRange(at, at);
  if (document.execCommand?.("insertText", false, text)) return;
  textArea.setRangeText(text, at, at, "end");
  textArea.dispatchEvent(new Event("input", { bubbles: true }));
}

function citeAtCursor(textArea: NonNullable<TextArea>, key: string) {
  const at = markPlace(textArea.value, textArea.selectionEnd ?? 0);
  insertAt(textArea, at, `[^${key}]`);
}

/** Today here, as 2024-03-02. */
function today(): string {
  const now = new Date();
  const two = (n: number) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}`;
}

/** An address as typed on a phone, where the https:// is left off. */
const withScheme = (typed: string) => {
  const text = typed.trim();
  return !text || /^[a-z][a-z\d+.-]*:/i.test(text) ? text : `https://${text}`;
};

/** The usual Markdown buttons, and "Cite". */
export function CiteControls({ textArea }: MarkdownControlsProps) {
  const [known, setKnown] = useState<Source[]>();
  const button = useRef<HTMLButtonElement>(null);
  const panelId = useId();
  const close = () => setKnown(undefined);

  return (
    <>
      <DefaultControls textArea={textArea} />
      <Button
        ref={button}
        type="button"
        size="sm"
        variant="secondary"
        aria-expanded={Boolean(known)}
        aria-controls={known && panelId}
        onClick={() =>
          known
            ? close()
            : setKnown([...readSources(textArea?.value ?? "").sources.values()])
        }
      >
        Cite
      </Button>
      {known && textArea && (
        <CitePanel
          id={panelId}
          known={known}
          onCancel={() => {
            close();
            button.current?.focus();
          }}
          onCite={(key, draft) => {
            close();
            const cursor = textArea.selectionEnd ?? 0;
            if (draft) {
              const text = textArea.value;
              insertAt(
                textArea,
                text.length,
                `${gapBefore(text)}${sourceText(key, draft)}\n`,
              );
              textArea.setSelectionRange(cursor, cursor);
            }
            citeAtCursor(textArea, key);
          }}
        />
      )}
    </>
  );
}

const FIELDS: {
  name: keyof SourceDraft;
  label: string;
  hint?: string;
  type?: string;
  address?: boolean;
}[] = [
  { name: "title", label: "Title" },
  { name: "by", label: "Author or publisher" },
  { name: "url", label: "Web address", address: true },
  { name: "published", label: "Published", hint: "2024-03-02, or just 2024" },
  { name: "read", label: "Date you read it", type: "date" },
  { name: "archive", label: "Archived copy (address)", address: true },
  { name: "quote", label: "Short quote" },
];

function CitePanel({
  id,
  known,
  onCite,
  onCancel,
}: {
  id: string;
  known: Source[];
  onCite: (key: string, draft?: SourceDraft) => void;
  onCancel: () => void;
}) {
  const [draft, setDraft] = useState<SourceDraft>(() => ({
    ...EMPTY_SOURCE,
    read: today(),
  }));
  const [wrong, setWrong] = useState<{
    field: keyof SourceDraft;
    message: string;
  }>();
  const fields = useRef<Partial<Record<keyof SourceDraft, HTMLInputElement>>>(
    {},
  );

  const refuse = (field: keyof SourceDraft, message: string) => {
    setWrong({ field, message });
    fields.current[field]?.focus();
  };
  const add = () => {
    const url = withScheme(draft.url);
    const archive = withScheme(draft.archive);
    if (!draft.title.trim()) return refuse("title", "Give it a title.");
    for (const [field, value] of [
      ["url", url],
      ["archive", archive],
    ] as const) {
      if (value && !webAddress(value)) {
        return refuse(field, "That isn't a web address.");
      }
    }
    const key = newKey(
      draft.title,
      known.map((source) => source.key),
    );
    onCite(key, {
      ...draft,
      url,
      archive,
      /* When a page was read matters; when a book was doesn't. */
      read: url ? draft.read : "",
    });
  };
  /* These fields sit in the page's own form: Enter must not save the page. */
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.nativeEvent.isComposing) return;
    if (event.key === "Escape") onCancel();
    else if (event.key === "Enter" && event.target instanceof HTMLInputElement)
      add();
    else return;
    event.preventDefault();
    event.stopPropagation();
  };

  return (
    <div
      id={id}
      role="group"
      aria-label="Cite a source"
      onKeyDown={onKeyDown}
      className="flex basis-full flex-col gap-4 rounded-md border border-border p-3"
    >
      {known.length > 0 && (
        <div>
          <p className="text-sm font-semibold">Cite one you have</p>
          <ul className="mt-1 flex flex-col">
            {known.map(({ key, title }) => (
              <li key={key}>
                <Button
                  type="button"
                  variant="ghost"
                  className="h-auto min-h-9 w-full justify-start px-2 py-1.5 text-left font-normal whitespace-normal wrap-anywhere pointer-coarse:min-h-11"
                  onClick={() => onCite(key)}
                >
                  {title}
                </Button>
              </li>
            ))}
          </ul>
        </div>
      )}
      <div>
        <p className="text-sm font-semibold">New source</p>
        <div className="mt-2 grid gap-3 sm:grid-cols-2">
          {FIELDS.map(({ name, label, hint, type = "text", address }) => {
            const fieldId = `${id}-${name}`;
            const error = wrong?.field === name ? wrong.message : undefined;
            return (
              <div
                key={name}
                className={
                  name === "title" || name === "quote" ? "sm:col-span-2" : ""
                }
              >
                <Label htmlFor={fieldId} className="py-1">
                  {label}
                </Label>
                <Input
                  ref={(element) => {
                    fields.current[name] = element ?? undefined;
                  }}
                  id={fieldId}
                  type={type}
                  value={draft[name]}
                  placeholder={hint}
                  onChange={(event) => {
                    setDraft({ ...draft, [name]: event.target.value });
                    if (error) setWrong(undefined);
                  }}
                  {...(address && {
                    inputMode: "url" as const,
                    autoCapitalize: "none",
                    autoCorrect: "off",
                    spellCheck: false,
                  })}
                  aria-invalid={error ? true : undefined}
                  aria-describedby={error && `${fieldId}-error`}
                />
                {error && (
                  <p
                    id={`${fieldId}-error`}
                    role="alert"
                    className="mt-1 text-sm text-destructive"
                  >
                    {error}
                  </p>
                )}
              </div>
            );
          })}
        </div>
        <p className="mt-2 text-sm text-muted-foreground">
          Only the title is needed. It is numbered and listed for you.
        </p>
      </div>
      <div className="flex gap-2">
        <Button type="button" size="sm" onClick={add}>
          Add and cite
        </Button>
        <Button type="button" size="sm" variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </div>
  );
}
