"use client";

import { CitedMarkdown } from ".";

/** An article as its page will draw it, with what is wrong with its citations. */
export function CitationPreview({ children }: { children: string }) {
  return <CitedMarkdown showProblems>{children}</CitedMarkdown>;
}
