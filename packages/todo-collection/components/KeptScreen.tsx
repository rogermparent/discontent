"use client";

import { useSyncExternalStore, type MouseEvent } from "react";
import type { TodoData } from "../controller/read";
import type { TodoButtons } from "../controller/types";
import { AgendaScreen } from "./AgendaScreen";
import { HomeScreen } from "./HomeScreen";
import { TodoScreen } from "./TodoScreen";

const never = () => () => {};

/**
 * Any of the lists, drawn from what this device kept while the app is out of
 * reach. A service worker answers with this page for each of theirs, so which
 * one it is stands in the address. A page has the whole history in it, so
 * Rewind works too.
 */
export function KeptScreen({
  data,
  owner,
  heading,
  buttons,
}: {
  data: TodoData;
  owner: string;
  heading: string;
  buttons: TodoButtons;
}) {
  const path = useSyncExternalStore(
    never,
    () => window.location.pathname,
    () => undefined,
  );
  if (path === undefined) return null;

  /* A link asks the app for the next page first, which isn't there to answer. */
  const follow = (event: MouseEvent) => {
    const link = (event.target as Element).closest("a");
    if (!link || link.origin !== window.location.origin) return;
    event.preventDefault();
    event.stopPropagation();
    window.location.assign(link.href);
  };
  const [, kind, id = ""] = path.split("/");
  const shared = { data, owner, buttons, kept: true };
  return (
    <div className="contents" onClickCapture={follow}>
      {kind === "list" && data.now.lists.some((one) => one.id === id) ? (
        <TodoScreen {...shared} show={{ list: id }} />
      ) : kind === "together" &&
        data.now.together.some((one) => one.id === id) ? (
        <TodoScreen {...shared} show={{ together: id }} />
      ) : kind === "agenda" ? (
        <AgendaScreen {...shared} />
      ) : (
        <HomeScreen {...shared} heading={heading} />
      )}
    </div>
  );
}
