"use client";

/*
 * What Share says of a recipe's two links, on its page and in the app's menu
 * on a held link: which site each one opens, who can open it, and whether the
 * public site's recipe is this one.
 */
import Link from "next/link";
import type { ReactNode } from "react";
import { editorReach } from "../../../util/recipeLink";
import type { LinkState, PublicCopy, PublicLink } from "./useLinkState";

export const PUBLIC_LINK = "Link to your public site";
export const EDITOR_LINK = "Link to this editor";

const COPY: Record<PublicCopy, string> = {
  same: "Anyone can open it, and it’s up to date.",
  older: "Anyone can open it, but it’s an older version.",
  untold:
    "Anyone can open it. It can’t say if it’s up to date until your next Deploy.",
};

const NO_LINK: Record<"asking" | "missing", string> = {
  asking: "Checking your public site…",
  missing: "Not on your public site yet. Build and Deploy it first.",
};

/** Where the public site's address is set. */
const Setting = () => (
  <Link href="/export" className="underline underline-offset-2">
    Settings › Export
  </Link>
);

/** What an address that isn't a public site's needs, for the owner. */
export const ADDRESS_NOTES: Record<
  Extract<LinkState, "unset" | "editor">,
  ReactNode
> = {
  unset: (
    <>
      Needs your public site’s address, in <Setting />.
    </>
  ),
  editor: (
    <>
      Your public site’s address is set to this editor’s own. Change it in{" "}
      <Setting />.
    </>
  ),
};

/** Of the link to the public site, for whoever runs both. */
export function publicLinkNote({
  state,
  copy,
  address,
}: PublicLink): ReactNode {
  if (state === "live") return copy ? COPY[copy] : "Anyone can open it.";
  if (state === "unset" || state === "editor") return ADDRESS_NOTES[state];
  return state === "unknown"
    ? /* The name, since a wrong one set by mistake ends here too. */
      `Couldn’t reach ${new URL(address!).hostname} to check it’s there. Close this and try again.`
    : NO_LINK[state];
}

/** Of the link to the editor, which reads to anyone who can reach it. */
export function editorLinkNote(origin: string): string {
  const reach = editorReach(origin);
  if (reach === "computer") {
    return "The recipe as it is now. Opens on this computer only.";
  }
  return reach === "network"
    ? "The recipe as it is now. Opens only on your own network."
    : `The recipe as it is now. Opens where ${new URL(origin).hostname} can be reached.`;
}

/** Said while a link to an older copy is what would be sent. */
export function OlderCopy({ builtAt }: Pick<PublicLink, "builtAt">) {
  return (
    <p
      data-testid="older-copy"
      className="border-l-2 border-warning pl-3 text-sm"
    >
      This recipe has changed since your public site was built
      {builtAt === undefined ? null : (
        <>
          {" "}
          on{" "}
          <time dateTime={new Date(builtAt).toISOString()}>
            {new Date(builtAt).toLocaleString(undefined, {
              dateStyle: "medium",
              timeStyle: "short",
            })}
          </time>
        </>
      )}
      .{" "}
      <Link href="/export" className="underline underline-offset-2">
        Build and Deploy
      </Link>{" "}
      to send the changes too.
    </p>
  );
}
