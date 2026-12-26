"use client";

import { useMemo, type ReactNode } from "react";
import type { BesidePageProps } from "recipe-website-common/components/AppShell/Beside";
import { BesidePage } from "recipe-website-common/components/LibraryPages/BesidePage";
import { LibraryPagesContext } from "recipe-website-common/components/LibraryPages/extras";
import type { Library } from "recipe-website-common/library/library";
import { siteExtras } from "../kept/KeptApp";

const NOT_HERE = {
  notHere: "It may have been deleted, or be newer than what was read.",
};

function Extras({
  library,
  children,
}: {
  library: Library;
  children: ReactNode;
}) {
  const extras = useMemo(() => siteExtras(library, NOT_HERE), [library]);
  return <LibraryPagesContext value={extras}>{children}</LibraryPagesContext>;
}

/** The page beside another on the public site, with its reader's own lists. */
export function SiteBesidePage(props: BesidePageProps) {
  return (
    <BesidePage
      {...props}
      extras={(library, page) => <Extras library={library}>{page}</Extras>}
    />
  );
}
