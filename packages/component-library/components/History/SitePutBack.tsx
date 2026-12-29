"use client";

import type { SiteVersion } from "@discontent/cms/git/siteHistory";
import { PutBackPanel, type PutBackOutcome } from "./PutBackPanel";

/** `PutBackPanel` for one of a site's things, sending what was ticked. */
export function SitePutBack({
  version: { commit, kind, slug, kindLabel, parts, gone, base },
  putBack,
}: {
  version: SiteVersion;
  putBack(input: unknown): Promise<PutBackOutcome>;
}) {
  return (
    <PutBackPanel
      noun={kindLabel.toLowerCase()}
      parts={parts}
      gone={gone}
      putBack={(picked) =>
        putBack({
          commit,
          kind,
          slug,
          parts: picked,
          ...(base === undefined ? {} : { base }),
        })
      }
      doneHref="/history?done=1"
    />
  );
}
