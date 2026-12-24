"use client";

import { useEffect, useRef, useState } from "react";
import { ListPlusIcon } from "lucide-react";
import {
  addRecipeToGroup,
  groupChoicesFor,
} from "recipe-editor/controller/actions/groups";
import {
  useRegisterItemActions,
  type ItemAction,
  type MenuItem,
} from "recipe-website-common/components/AppShell/itemActions";
import { GroupChoiceList } from "recipe-website-common/components/GroupPicker";
import type { GroupChoice } from "recipe-website-common/util/groupChoices";
import { useOffline } from "./offlineState";
import { appShell } from "./shellInstance";

const UNREACHED =
  "Couldn't reach the editor. Check the connection and try again.";

/** The recipe page's Group picker, for a recipe that isn't open. */
function AddToGroup({ item, done }: { item: MenuItem; done: () => void }) {
  const offline = useOffline();
  const [groups, setGroups] = useState<readonly GroupChoice[]>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const box = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const { slug } = item;

  useEffect(() => {
    /* The row pressed is gone. Not the filter: a phone's keyboard would
     * cover the groups. */
    box.current?.focus();
  }, []);
  useEffect(() => {
    if (offline) return;
    let gone = false;
    groupChoicesFor(slug)
      .catch(() => ({ error: UNREACHED }))
      .then((answer) => {
        if (gone) return;
        if ("error" in answer) setError(answer.error);
        else setGroups(answer.groups);
      });
    return () => {
      gone = true;
    };
  }, [slug, offline]);
  useEffect(() => {
    if (groups && document.activeElement === box.current) list.current?.focus();
  }, [groups]);

  const pick = async (group: GroupChoice) => {
    setBusy(true);
    setError("");
    const answer = await addRecipeToGroup(group.slug, slug).catch(() => ({
      error: UNREACHED,
    }));
    setBusy(false);
    if ("error" in answer) {
      setError(answer.error);
      return;
    }
    done();
    appShell()?.say(`Added to ${answer.name}`, {
      url: `/group/${answer.slug}`,
      label: "Open",
    });
  };

  return (
    <div
      ref={box}
      tabIndex={-1}
      className="flex min-h-0 flex-col gap-1 outline-none"
      onClick={(event) => {
        /* A group it is already in, or "New group…". */
        if ((event.target as Element).closest("a")) done();
      }}
    >
      {offline ? (
        <p className="px-2 py-2 text-sm">
          Offline: adding to a plan or group needs the editor.
        </p>
      ) : groups ? (
        <GroupChoiceList
          ref={list}
          groups={groups}
          pick={pick}
          already={(group) => group.hasRecipe}
          busy={busy}
          newHref={`/group/new?recipe=${encodeURIComponent(slug)}`}
          heading="Add to a plan or group"
          testId="link-menu-group"
        />
      ) : error ? null : (
        <p role="status" className="px-2 py-2 text-sm text-muted-foreground">
          Loading your plans and groups…
        </p>
      )}
      {error && !offline ? (
        <p role="alert" className="px-2 py-1 text-sm text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  );
}

const ACTIONS: readonly ItemAction[] = [
  {
    id: "add-to-group",
    label: "Add to a plan or group…",
    icon: ListPlusIcon,
    kinds: ["recipe"],
    panel: AddToGroup,
  },
];

/**
 * 70i: what a signed-in owner can do from the app's own menu on a link, more
 * than a reader can (`AppShell/itemActions.ts`). The layout mounts it for an
 * owner only; the actions check the session themselves.
 */
export function OwnerItemActions() {
  useRegisterItemActions(ACTIONS);
  return null;
}
