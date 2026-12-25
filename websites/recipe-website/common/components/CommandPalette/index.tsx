"use client";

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
import { usePathname } from "next/navigation";
import { prefetchSearchCorpus } from "../SearchForm/searchCorpus";
import { PaletteAskRegistry, type PaletteAskHandler } from "./askSlot";
import { PaletteActionRegistry, type PaletteAction } from "./actionSlot";
import { PaletteOpening } from "./PaletteOpening";
import {
  loadedPalette,
  loadPalette,
  type PaletteComponent,
} from "./loadPalette";

/*
 * ⌘K's opener, on every page. The palette itself (`PaletteDialog.tsx`: the
 * search, its language, cmdk and every row) is a file of its own, fetched the
 * first time someone reaches for it, so a first visit that searches nothing
 * downloads none of it. Keep this file's imports light;
 * `test/lightFirstVisit.test.ts` says when one isn't.
 */

/** Closed this long, it is unmounted: its closing animation is over. */
const CLOSED_FOR_MS = 1_000;

// --- context: lets the header trigger open the palette without lifting state
// into the server SiteHeader (the trigger just consumes `openPalette`). ---

interface CommandPaletteContextValue {
  openPalette: () => void;
  closePalette: () => void;
  /** Someone is about to open it (a pointer or the focus on a trigger). */
  preparePalette: () => void;
}

const CommandPaletteContext = createContext<
  CommandPaletteContextValue | undefined
>(undefined);

export function useCommandPalette(): CommandPaletteContextValue {
  const context = useContext(CommandPaletteContext);
  if (context === undefined) {
    throw new Error(
      "useCommandPalette must be used within a CommandPalette provider",
    );
  }
  return context;
}

export interface CommandPaletteProps {
  children: ReactNode;
  /** Owner (signed-in editor) → owner "Go to" destinations are shown. */
  isOwner?: boolean;
  /**
   * Editor-injected Sign In/Out `CommandItem`. Supplied as a ReactNode (mirroring
   * the `footerNavItems` precedent) rather than importing the editor's sign-in
   * here — that lives only in the editor app, so a direct import would break the
   * static `export` build that also bundles this shared component. Absent in
   * export → no auth action, which is correct for the reader site.
   */
  authAction?: ReactNode;
  /**
   * Editor-injected Ask (43q): a component that registers a
   * `PaletteAskHandler` (`useRegisterPaletteAsk`). Absent on the export, so
   * the palette there has no Ask row, no Tab-to-Ask and no model call.
   */
  askSlot?: ReactNode;
}

/**
 * Opens the command palette, from the shortcut and the header's trigger, and
 * holds what outlives an opening: whether it is open, the editor's Ask and
 * the actions mounted components offer.
 *
 * Mounted once inside `AppProviders`, it *wraps* the app tree so the header's
 * `PaletteTrigger` can open it via context.
 */
export function CommandPalette({
  children,
  isOwner = false,
  authAction,
  askSlot,
}: CommandPaletteProps) {
  const [open, setOpen] = useState(false);
  /** Mounted: open, or closed a moment ago. */
  const [mounted, setMounted] = useState(false);
  const [Dialog, setDialog] = useState<PaletteComponent>();
  const [failed, setFailed] = useState(false);
  /* Opened before it had loaded: `PaletteOpening` takes the keys until the
   * dialog's own field has the focus. */
  const [waiting, setWaiting] = useState(false);
  const [typed, setTyped] = useState("");
  const [composing, setComposing] = useState(false);

  const [askHandler, setAskHandler] = useState<PaletteAskHandler>();
  const registerAsk = useCallback(
    (handler: PaletteAskHandler | undefined) => setAskHandler(handler),
    [],
  );
  /* 70b: what mounted components offer, while they are there. */
  const [offered, setOffered] = useState<readonly (readonly PaletteAction[])[]>(
    [],
  );
  const registerActions = useCallback((actions: readonly PaletteAction[]) => {
    setOffered((others) => [...others, actions]);
    return () =>
      setOffered((all) => all.filter((others) => others !== actions));
  }, []);
  const actions = useMemo(() => offered.flat(), [offered]);

  /* Only a failure while it is wanted is said; `openPalette` asks again. */
  const preparePalette = useCallback(() => {
    void loadPalette().catch(() => undefined);
  }, []);
  const openPalette = useCallback(() => {
    const ready = loadedPalette();
    setFailed(false);
    setTyped("");
    setComposing(false);
    setWaiting(!ready);
    setMounted(true);
    setOpen(true);
    if (ready) setDialog(() => ready);
    else {
      loadPalette().then(
        (dialog) => setDialog(() => dialog),
        () => setFailed(true),
      );
    }
    /* The documents beside the code, not after it. */
    void prefetchSearchCorpus({ ingredients: true });
  }, []);
  const closePalette = useCallback(() => setOpen(false), []);
  const onOpenChange = useCallback(
    (next: boolean) => (next ? openPalette() : closePalette()),
    [openPalette, closePalette],
  );

  // ⌘K / Ctrl-K toggle. The effect only *registers* the listener; the state
  // update lives in the handler, not the effect body, so it satisfies
  // eslint-plugin-react-hooks@7's `set-state-in-effect` rule.
  const isOpen = useRef(open);
  useEffect(() => {
    isOpen.current = open;
  }, [open]);
  useEffect(() => {
    const onKeydown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        onOpenChange(!isOpen.current);
      }
    };
    window.addEventListener("keydown", onKeydown);
    return () => window.removeEventListener("keydown", onKeydown);
  }, [onOpenChange]);

  // Close on route change, same derived-state pattern as `SidebarLayout`: compare
  // the live pathname to the last one seen and reset during render.
  const pathname = usePathname();
  const [lastPath, setLastPath] = useState(pathname);
  if (pathname !== lastPath) {
    setLastPath(pathname);
    setOpen(false);
  }

  /* Its search stops with it: `/search` has one of its own. */
  useEffect(() => {
    if (open || !mounted) return;
    const timer = setTimeout(() => setMounted(false), CLOSED_FOR_MS);
    return () => clearTimeout(timer);
  }, [open, mounted]);

  const contextValue = useMemo<CommandPaletteContextValue>(
    () => ({ openPalette, closePalette, preparePalette }),
    [openPalette, closePalette, preparePalette],
  );
  const onReady = useCallback(() => {
    setWaiting(false);
    setTyped("");
  }, []);

  return (
    <CommandPaletteContext.Provider value={contextValue}>
      <PaletteAskRegistry.Provider value={registerAsk}>
        <PaletteActionRegistry.Provider value={registerActions}>
          {children}
        </PaletteActionRegistry.Provider>
        {askSlot}
      </PaletteAskRegistry.Provider>
      {open && waiting && (
        <PaletteOpening
          typed={typed}
          onTyped={setTyped}
          onComposing={setComposing}
          failed={failed}
          onClose={closePalette}
        />
      )}
      {/* Not in the middle of a composed character: it would be lost. */}
      {mounted && Dialog && !composing && (
        <Dialog
          open={open}
          onOpenChange={onOpenChange}
          typed={waiting ? typed : ""}
          onReady={onReady}
          isOwner={isOwner}
          authAction={authAction}
          askHandler={askHandler}
          actions={actions}
        />
      )}
    </CommandPaletteContext.Provider>
  );
}
