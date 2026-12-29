"use client";

import Link from "next/link";
import {
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { Button } from "@/components/Button";
import {
  matchAd,
  type AdMatch,
  type LineElsewhere,
  type ResumeToMatch,
} from "./matchAd";
import type { AdTerm } from "./readAd";

/**
 * The ad, kept in this tab alone so that it is still here after a trip to
 * the edit form, or beside another resume. A closed tab forgets it.
 */
const KEPT_AD = "resume-job-ad";

function keptAd(): string {
  try {
    return sessionStorage.getItem(KEPT_AD) ?? "";
  } catch {
    return "";
  }
}

function keepAd(ad: string) {
  try {
    if (ad) sessionStorage.setItem(KEPT_AD, ad);
    else sessionStorage.removeItem(KEPT_AD);
  } catch {
    /* Storage is off or full: the box still works. */
  }
}

function Group({
  title,
  note,
  children,
}: {
  title: string;
  note?: string;
  children: ReactNode;
}) {
  return (
    <section aria-label={title} className="my-4">
      <h2 className="text-lg font-bold">{title}</h2>
      {note && <p className="text-sm text-slate-300">{note}</p>}
      {children}
    </section>
  );
}

function Asked({ term: { label, count, nice, said } }: { term: AdTerm }) {
  const asked = [count > 1 && `${count} times`, nice && "nice to have"]
    .filter(Boolean)
    .join(", ");
  return (
    <>
      <span className="font-semibold">{label}</span>
      {asked && <span className="text-sm text-slate-300"> ({asked})</span>}
      {said !== label && (
        <span className="block text-sm text-slate-300">The ad: “{said}”</span>
      )}
    </>
  );
}

function LineToCopy({ line }: { line: LineElsewhere }) {
  const [copied, setCopied] = useState<"yes" | "no">();
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(line.text);
      setCopied("yes");
    } catch {
      setCopied("no");
    }
  };
  return (
    <li className="my-1 rounded-md bg-slate-900 p-2 text-sm">
      <p className="wrap-break-word">{line.text}</p>
      <div className="mt-1 flex flex-row flex-wrap items-center gap-x-3 gap-y-1">
        <Button onClick={copy}>
          Copy <span className="sr-only">“{line.text}”</span>
        </Button>
        <span className="text-slate-300">
          {line.where}, on{" "}
          <Link href={`/resume/${line.slug}`} className="underline">
            {line.name}
          </Link>
        </span>
        <span role="status">
          {copied === "yes" && "Copied"}
          {copied === "no" && "Couldn’t copy it. Select the line instead."}
        </span>
      </div>
    </li>
  );
}

function Results({
  match: { has, elsewhere, nowhere, otherWords, checks, skipped },
  slug,
  readAll,
  onReadAll,
}: {
  match: AdMatch;
  slug: string;
  readAll: boolean;
  onReadAll: () => void;
}) {
  const asked = has.length + elsewhere.length + nowhere.length;
  return (
    <>
      <p role="status" className="my-3 font-semibold">
        {asked === 0
          ? "No skills found in that text. Is it the whole ad?"
          : `This resume says ${has.length} of the ${asked} things the ad names.`}
      </p>
      {elsewhere.length > 0 && (
        <Group
          title="Missing here, but on another of your resumes"
          note="Copy a line, then put it in with Edit."
        >
          <ul>
            {elsewhere.map((term) => (
              <li key={term.label} className="my-3">
                <Asked term={term} />
                <ul>
                  {term.lines.map((line) => (
                    <LineToCopy key={line.text} line={line} />
                  ))}
                </ul>
              </li>
            ))}
          </ul>
        </Group>
      )}
      {nowhere.length > 0 && (
        <Group
          title="Not on any of your resumes"
          note="Add one only if it’s true of you. You may have it in other words."
        >
          <ul>
            {nowhere.map((term) => (
              <li key={term.label} className="my-2">
                <Asked term={term} />
              </li>
            ))}
          </ul>
        </Group>
      )}
      {has.length > 0 && (
        <Group title="On this resume">
          <ul>
            {has.map(({ label, as, where }) => (
              <li key={label} className="my-1">
                <span className="font-semibold">{label}</span>
                <span className="text-sm text-slate-300">
                  {as && <> as “{as}”</>} under {where}
                </span>
              </li>
            ))}
          </ul>
        </Group>
      )}
      {checks.length > 0 && (
        <Group
          title="Check these yourself"
          note="Years, degrees, licenses and the like, which matching words can’t settle."
        >
          <ul className="list-disc pl-5 text-sm">
            {checks.map((check, i) => (
              <li key={i} className="my-1">
                {check}
              </li>
            ))}
          </ul>
        </Group>
      )}
      {otherWords.length > 0 && (
        <details className="my-4">
          <summary>Other words in the ad that this resume doesn’t use</summary>
          <p className="my-1 text-sm">{otherWords.join(", ")}</p>
        </details>
      )}
      {skipped.length > 0 && !readAll && (
        <p className="my-4 text-sm">
          Left out: {skipped.map((heading) => `“${heading}”`).join(", ")}.{" "}
          <Button onClick={onReadAll}>Read those too</Button>
        </p>
      )}
      <Link
        href={`/resume/${slug}/edit`}
        className="inline-block underline bg-slate-700 rounded-md text-sm py-1 px-2"
      >
        Edit this resume
      </Link>
    </>
  );
}

/**
 * Paste a job ad, see which of the things it names this resume says. All of
 * it happens in the browser: neither the ad nor a resume is sent anywhere.
 */
export function JobMatch({
  resume,
  others,
  company,
}: {
  resume: ResumeToMatch;
  others: ResumeToMatch[];
  /** Who the ad is from: its name isn't a skill. */
  company: string;
}) {
  const box = useRef<HTMLTextAreaElement>(null);
  const [ad, setAd] = useState("");
  const [readAll, setReadAll] = useState(false);

  /* What was pasted before the page was ready wins over what was kept. */
  useEffect(() => {
    const field = box.current;
    if (!field) return;
    field.value ||= keptAd();
    setAd(field.value);
  }, []);

  const change = (text: string) => {
    keepAd(text);
    setAd(text);
    setReadAll(false);
  };

  const shown = useDeferredValue(ad);
  const match = useMemo(
    () =>
      shown.trim()
        ? matchAd(shown, resume, others, { ignore: [company], readAll })
        : undefined,
    [shown, resume, others, company, readAll],
  );

  return (
    <div>
      <label htmlFor="job-ad" className="font-semibold">
        The job ad
      </label>
      <textarea
        ref={box}
        id="job-ad"
        rows={10}
        aria-describedby="job-ad-hint"
        onChange={(event) => change(event.target.value)}
        className="block w-full rounded-md border border-slate-500 bg-slate-900 p-2"
      />
      <p id="job-ad-hint" className="my-1 text-sm text-slate-300">
        Paste the whole ad. It is read here in your browser and isn’t sent
        anywhere. This tab remembers it until you clear it or close the tab.
      </p>
      {ad && (
        <Button
          onClick={() => {
            if (box.current) box.current.value = "";
            change("");
            box.current?.focus();
          }}
        >
          Clear
        </Button>
      )}
      {match && (
        <Results
          match={match}
          slug={resume.slug}
          readAll={readAll}
          onReadAll={() => setReadAll(true)}
        />
      )}
    </div>
  );
}
