"use client";

import { useRouter } from "next/navigation";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { AwayAddsContext } from "recipe-website-common/context/AwayAddsContext";
import type { AwayChange } from "recipe-website-common/util/awayChanges";
import { announceShoppingChange } from "recipe-website-common/util/shoppingOfflineDb";
import { tellShoppingAdded } from "recipe-website-common/util/shoppingLeft";
import { askToKeepMine } from "../away/mine";
import { editorReachable } from "../pwa/editorReachable";
import { isOffline, useOffline } from "../pwa/offlineState";
import { LeaveGuard } from "./LeaveGuard";
import { sendOutbox, type SendOutcome } from "./send";
import {
  claimOutbox,
  keepChange,
  newChangeId,
  onOutboxChange,
  readOutbox,
  requestOutboxSync,
  updateOutbox,
  type OutboxState,
} from "./store";
import { keptText } from "./words";

/** How long a press waits to hear whether the editor is there. */
export const REACH_MS = 3_000;
/** While something waits and the app is looked at, the editor is asked again. */
const EVERY_MS = 45_000;

export interface Outbox extends OutboxState {
  /** False until this device's changes have been read. */
  read: boolean;
  /** `sending`, or how the last send went. */
  status?: SendOutcome | "sending";
  signedIn: boolean;
  /** Keep a change to send later, in place of the waiting `instead`. */
  keep(change: AwayChange, id: string, instead?: string): Promise<void>;
  remove(id: string): Promise<void>;
  /** Send one the editor couldn't make, again. */
  retry(id: string): Promise<void>;
  /** What was sent has been seen. */
  seen(): void;
  /** Changes sent and not yet seen, by the worker with the app closed too. */
  news: number;
}

const OutboxContext = createContext<Outbox | undefined>(undefined);

export function useOutbox(): Outbox | undefined {
  return useContext(OutboxContext);
}

const NOTHING: OutboxState = { waiting: [], sent: [] };

/** When what was sent was last looked at. */
const SEEN_KEY = "recipe-outbox-seen";

function readSeen(): number {
  try {
    return Number(localStorage.getItem(SEEN_KEY)) || 0;
  } catch {
    return 0;
  }
}

/**
 * What a person does while the editor is out of reach is kept on the device
 * and sent once it answers (`docs/away-changes.md`): when the app opens, comes
 * back into view or online, and every little while it is looked at. Chrome's
 * Background Sync does it with the app closed; an iPhone has none.
 *
 * `owner` is the signed-in account (`sessionKeyOf`), or null for a guest, who
 * is told that something waits and sends nothing.
 */
export function OutboxProvider({
  owner,
  children,
}: {
  owner: string | null;
  children: ReactNode;
}) {
  const router = useRouter();
  const [state, setState] = useState<OutboxState>();
  const [status, setStatus] = useState<Outbox["status"]>();
  const [seenAt, setSeenAt] = useState(0);
  const away = useOffline();
  const busy = useRef(false);
  /* A read or a send can outlive the page it was for. */
  const here = useRef(false);

  const refresh = useCallback(async () => {
    const next = await readOutbox().catch(() => NOTHING);
    if (!here.current) return next;
    setSeenAt((at) => Math.max(at, readSeen()));
    setState({
      waiting: next.waiting.filter(
        (kept) => !owner || !kept.owner || kept.owner === owner,
      ),
      sent: next.sent,
    });
    return next;
  }, [owner]);

  const attempt = useCallback(async () => {
    if (!owner || busy.current) return;
    busy.current = true;
    const say = (how: Outbox["status"]) => {
      if (here.current) setStatus(how);
    };
    try {
      const before = await readOutbox();
      if (!before.waiting.some((kept) => !kept.why)) return;
      if (!navigator.onLine || !(await editorReachable())) {
        say("later");
        return;
      }
      say("sending");
      const outcome = await sendOutbox(owner);
      const after = await refresh();
      const known = new Set(before.sent.map(({ id }) => id));
      say(outcome);
      if (after.sent.every(({ id }) => known.has(id))) return;
      /* An open list or recipe shows what has just been added. */
      askToKeepMine();
      tellShoppingAdded();
      announceShoppingChange();
      if (here.current && !isOffline()) router.refresh();
    } catch {
      say("later");
    } finally {
      busy.current = false;
    }
  }, [owner, refresh, router]);

  useEffect(() => {
    let stopped = false;
    here.current = true;
    const go = () => {
      if (!stopped && document.visibilityState === "visible") void attempt();
    };
    const onMessage = (event: MessageEvent) => {
      if ((event.data as { type?: string } | null)?.type === "editor-back") {
        go();
      }
    };
    void (async () => {
      if (owner) await claimOutbox(owner).catch(() => undefined);
      const { waiting } = await refresh();
      if (stopped || waiting.length === 0) return;
      void requestOutboxSync();
      go();
    })();
    const stopListening = onOutboxChange(() => void refresh());
    const container = navigator.serviceWorker;
    container?.addEventListener("message", onMessage);
    window.addEventListener("online", go);
    document.addEventListener("visibilitychange", go);
    const timer = setInterval(go, EVERY_MS);
    return () => {
      stopped = true;
      here.current = false;
      stopListening();
      container?.removeEventListener("message", onMessage);
      window.removeEventListener("online", go);
      document.removeEventListener("visibilitychange", go);
      clearInterval(timer);
    };
  }, [owner, refresh, attempt]);

  const outbox = useMemo<Outbox>(
    () => ({
      ...(state ?? NOTHING),
      read: state !== undefined,
      status,
      signedIn: owner !== null,
      news: state?.sent.filter(({ at }) => at > seenAt).length ?? 0,
      seen: () => {
        const now = Date.now();
        setSeenAt(now);
        try {
          localStorage.setItem(SEEN_KEY, String(now));
        } catch {
          /* Told again on the next page. */
        }
      },
      keep: async (change, id, instead) => {
        if (!owner) throw new Error("Nobody is signed in to keep it for");
        await keepChange(owner, change, id, instead);
        await refresh();
      },
      remove: async (id) => {
        await updateOutbox(() => ({ drop: [id] }));
        await refresh();
      },
      retry: async (id) => {
        await updateOutbox(({ waiting }) => ({
          keep: waiting
            .filter((kept) => kept.id === id)
            .map(({ why: _why, open: _open, ...kept }) => kept),
        }));
        await refresh();
        await attempt();
      },
    }),
    [state, status, owner, seenAt, refresh, attempt],
  );

  const adds = useMemo(
    () =>
      owner
        ? {
            away,
            async through<T>(
              change: AwayChange,
              send: (id: string) => Promise<T>,
            ) {
              const id = newChangeId();
              if (!isOffline() && (await editorReachable(REACH_MS))) {
                try {
                  return await send(id);
                } catch {
                  /* It may have landed: kept under the id it was sent with. */
                }
              }
              await keepChange(owner, change, id);
              return { kept: keptText(change) };
            },
          }
        : undefined,
    [owner, away],
  );

  return (
    <OutboxContext value={outbox}>
      <AwayAddsContext value={adds}>{children}</AwayAddsContext>
      {owner ? <LeaveGuard owner={owner} /> : null}
    </OutboxContext>
  );
}
