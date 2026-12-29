"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/Button";
import { countPages, PAGE_WIDTH, type KeptBlock } from "./countPages";

/**
 * Lays a hidden copy of the resume out at the printed width and counts its
 * pages. A section's heading and its first entry are one block, as the print
 * styles keep them.
 */
function measurePages(resume: HTMLElement): number {
  const copy = resume.cloneNode(true) as HTMLElement;
  copy.removeAttribute("id");
  copy.setAttribute("aria-hidden", "true");
  copy.inert = true;
  Object.assign(copy.style, {
    position: "absolute",
    top: "0",
    left: "0",
    visibility: "hidden",
    width: `${PAGE_WIDTH}px`,
    height: "auto",
    padding: "0",
  });
  document.body.append(copy);
  try {
    const start = copy.getBoundingClientRect().top;
    const blocks: KeptBlock[] = [];
    let headingTop: number | undefined;
    for (const part of copy.querySelectorAll<HTMLElement>("[data-print]")) {
      const { top, bottom } = part.getBoundingClientRect();
      if (part.dataset.print === "heading") {
        headingTop = top - start;
        continue;
      }
      blocks.push({ top: headingTop ?? top - start, bottom: bottom - start });
      headingTop = undefined;
    }
    /* The content's own end: a last margin never starts another page. */
    const content = copy.firstElementChild ?? copy;
    const height = content.getBoundingClientRect().bottom - start;
    return countPages(height, blocks);
  } finally {
    copy.remove();
  }
}

/** "2 pages, Letter size." for the resume on this page, once measured. */
export function PageCount({ resumeId }: { resumeId: string }) {
  const [pages, setPages] = useState<number>();
  useEffect(() => {
    let left = false;
    /* After the fonts, which set where the lines wrap. */
    Promise.resolve(document.fonts?.ready).then(() => {
      const resume = document.getElementById(resumeId);
      if (!left && resume) setPages(measurePages(resume));
    });
    return () => {
      left = true;
    };
  }, [resumeId]);

  if (pages === undefined) return null;
  return (
    <>
      {pages} {pages === 1 ? "page" : "pages"}, Letter size.
    </>
  );
}

/**
 * What to know before a resume is sent: how many pages it prints on, what
 * the PDF will be called, and any address that couldn't be made a link.
 * Screen only.
 */
export function ResumeChecks({
  resumeId,
  title,
  unlinked,
}: {
  /** `id` of the resume on this page. */
  resumeId: string;
  title: string;
  unlinked: { field: string; typed: string }[];
}) {
  return (
    <section
      aria-label="Before you send it"
      className="w-full max-w-xl p-2 text-sm print:hidden"
    >
      {unlinked.length > 0 && (
        <ul className="mb-2 text-amber-300">
          {unlinked.map(({ field, typed }, i) => (
            <li key={i}>
              {field}: “{typed}” isn’t an address a link can open, so it prints
              as plain text.
            </li>
          ))}
        </ul>
      )}
      <div className="flex flex-row flex-wrap items-center gap-x-3 gap-y-1">
        <Button onClick={() => window.print()}>Save as PDF</Button>
        <p>
          <PageCount resumeId={resumeId} /> File name: {title}.pdf
        </p>
      </div>
    </section>
  );
}
