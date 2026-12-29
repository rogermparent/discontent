"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { CopyIcon, SendIcon } from "lucide-react";
import { Button } from "@discontent/component-library/components/ui/button";
import type { MenuItem } from "recipe-website-common/components/AppShell/itemActions";
import { copyLink } from "recipe-website-common/components/AppShell/LinkMenu";
import { dishQuery } from "recipe-website-common/components/CookingNow/cookingNow";
import {
  EDITOR_LINK,
  editorLinkNote,
  OlderCopy,
  PUBLIC_LINK,
  publicLinkNote,
} from "recipe-website-common/components/View/SendRecipe/linkWords";
import {
  useLinkState,
  type PublicSite,
} from "recipe-website-common/components/View/SendRecipe/useLinkState";
import { recipeLink } from "recipe-website-common/util/recipeLink";
import { shareSiteFor } from "recipe-editor/controller/actions/shareRecipe";

/** One link: where it leads, and the two ways to hand it on. */
function LinkToSend({
  label,
  note,
  name,
  url,
  testId,
  done,
}: {
  label: string;
  note: ReactNode;
  /** The recipe's. */
  name: string;
  /** Undefined while there is none to send. */
  url?: string;
  testId: string;
  done: () => void;
}) {
  return (
    <section
      aria-label={label}
      data-testid={testId}
      className="flex flex-col gap-2 px-2 py-1.5 text-sm"
    >
      <p className="font-semibold">{label}</p>
      <div className="text-muted-foreground">{note}</div>
      <div className="flex gap-2">
        {typeof navigator.share === "function" && (
          <Button
            type="button"
            size="sm"
            className="h-11 flex-1"
            disabled={!url}
            onClick={() => {
              /* Closing the system's sheet rejects too. */
              void navigator.share({ title: name, url }).catch(() => undefined);
              done();
            }}
          >
            <SendIcon aria-hidden />
            Send
          </Button>
        )}
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="h-11 flex-1"
          disabled={!url}
          onClick={() => {
            void copyLink(url!);
            done();
          }}
        >
          <CopyIcon aria-hidden />
          Copy
        </Button>
      </div>
    </section>
  );
}

function PublicLinkToSend({
  item,
  site,
  done,
}: {
  item: MenuItem;
  site: PublicSite;
  done: () => void;
}) {
  const link = useLinkState(item.slug, site);
  return (
    <LinkToSend
      testId="link-menu-share-public"
      label={PUBLIC_LINK}
      name={item.name}
      url={link.state === "live" ? sameRecipe(link.address!, item) : undefined}
      note={
        <div className="flex flex-col gap-2" role="status">
          <p>{publicLinkNote(link)}</p>
          {link.copy === "older" && <OlderCopy builtAt={link.builtAt} />}
        </div>
      }
      done={done}
    />
  );
}

/** The held link's recipe at `address`, at the scale and picks it carries. */
const sameRecipe = (address: string, { slug, url }: MenuItem) =>
  recipeLink(
    address,
    slug,
    new URLSearchParams(dishQuery(new URL(url).search)),
  );

/**
 * "Share…" in the app's own menu on a recipe's link: the recipe page's two
 * links, each said for what it is (`docs/send-recipe.md`). The editor's needs
 * nothing asked, so it is there at once, and with the editor out of reach.
 */
export function ShareRecipe({
  item,
  done,
}: {
  item: MenuItem;
  done: () => void;
}) {
  const [site, setSite] = useState<PublicSite>();
  const [error, setError] = useState("");
  const box = useRef<HTMLDivElement>(null);
  const { slug } = item;
  useEffect(() => box.current?.focus(), []);
  useEffect(() => {
    let gone = false;
    void shareSiteFor(slug)
      .catch(() => ({
        error: "Couldn’t reach the editor to look up your public site.",
      }))
      .then((answer) => {
        if (gone) return;
        if ("error" in answer) setError(answer.error);
        else setSite(answer.site);
      });
    return () => {
      gone = true;
    };
  }, [slug]);
  const origin = site?.editor ?? window.location.origin;
  return (
    <div
      ref={box}
      tabIndex={-1}
      className="flex min-h-0 flex-col gap-2 overflow-y-auto outline-none"
      onClick={(event) => {
        if ((event.target as Element).closest("a")) done();
      }}
    >
      {site ? (
        <PublicLinkToSend item={item} site={site} done={done} />
      ) : (
        <LinkToSend
          testId="link-menu-share-public"
          label={PUBLIC_LINK}
          name={item.name}
          note={<p role="status">{error || "Checking your public site…"}</p>}
          done={done}
        />
      )}
      <LinkToSend
        testId="link-menu-share-editor"
        label={EDITOR_LINK}
        name={item.name}
        url={sameRecipe(origin, item)}
        note={<p>{editorLinkNote(origin)}</p>}
        done={done}
      />
    </div>
  );
}
