"use client";

import type { BesidePageProps } from "recipe-website-common/components/AppShell/Beside";
import { BesidePage } from "recipe-website-common/components/LibraryPages/BesidePage";
import {
  LibraryPagesContext,
  type LibraryPagesExtras,
} from "recipe-website-common/components/LibraryPages/extras";
import { AwayExtras } from "../away/AwayExtras";
import { readKeptLibrary } from "../away/library";

const NOT_HERE: LibraryPagesExtras = {
  notHere: "It may have been deleted, or be newer than what was read.",
};

const kept = async () => (await readKeptLibrary())?.library;

/** The page beside another in the editor: with an owner's adds, as away. */
export function EditorBesidePage(props: BesidePageProps) {
  return (
    <LibraryPagesContext value={NOT_HERE}>
      <BesidePage
        {...props}
        kept={kept}
        extras={(library, page) => (
          <AwayExtras library={library}>{page}</AwayExtras>
        )}
      />
    </LibraryPagesContext>
  );
}
