"use client";

import {
  Component,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ComponentType,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
} from "react";
import { useRouter } from "next/navigation";
import { ArrowLeftIcon, ArrowLeftRightIcon, XIcon } from "lucide-react";
import { Button } from "@discontent/component-library/components/ui/button";
import { PaneContext, type Pane } from "../../context/PageAddress";
import { EmptyState } from "../EmptyState";
import {
  PageKeeperContext,
  usePageKeeper,
  type Keeper,
} from "../../context/PageKeeper";
import { appShell } from "../../shell/appShell";
import { goesBeside, NOTHING_YET, type PairKind } from "../../shell/beside";
import { besideShare } from "../../state/kinds";
import { useAppState } from "../../state/useAppState";
import { closeBeside, openBeside, useSideBySide } from "./useBeside";

/** What draws the page beside (`BesidePage.tsx`), loaded when there is one. */
export type BesidePageProps = {
  /** Its path and search; "" when nothing is picked. */
  address: string;
  /** What the page in front is. */
  front: PairKind;
};

const LEAST = 25;
const MOST = 75;
const inRange = (share: number) => Math.min(MOST, Math.max(LEAST, share));

/** A plain left click on a link of this app, or undefined. */
function plainLink(event: MouseEvent): HTMLAnchorElement | undefined {
  if (event.defaultPrevented || event.button !== 0) return undefined;
  if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) {
    return undefined;
  }
  const link = (event.target as Element | null)?.closest?.("a[href]");
  if (!(link instanceof HTMLAnchorElement)) return undefined;
  if (link.target && link.target !== "_self") return undefined;
  if (link.hasAttribute("download")) return undefined;
  return link.origin === window.location.origin ? link : undefined;
}

const pathOf = ({ pathname, search, hash }: URL | HTMLAnchorElement) =>
  pathname + search + hash;

const bare = (address: string) => address.split(/[?#]/)[0];
const besideNow = () => appShell()?.getSnapshot()?.beside ?? NOTHING_YET;

/** Kept while the window lives: the pane's pages are none of the tab's. */
function memoryKeeper(): Keeper {
  const kept = new Map<string, unknown>();
  return {
    read: (name) => kept.get(name),
    write: (name, value) =>
      void (value === undefined ? kept.delete(name) : kept.set(name, value)),
  };
}

/** The line between the two, which moves. */
function Edge({ share, onShare }: { share: number; onShare: OnShare }) {
  const moving = useRef<number | null>(null);
  const at = (event: PointerEvent) =>
    inRange(100 - (event.clientX / document.documentElement.clientWidth) * 100);
  const drop = (event: PointerEvent<HTMLDivElement>) => {
    if (moving.current === null) return;
    moving.current = null;
    delete event.currentTarget.dataset.moving;
    onShare(at(event), true);
  };
  const onKeyDown = (event: KeyboardEvent) => {
    const to = {
      ArrowLeft: share + 5,
      ArrowRight: share - 5,
      Home: MOST,
      End: LEAST,
    }[event.key];
    if (to === undefined) return;
    event.preventDefault();
    onShare(inRange(to), true);
  };
  return (
    <div
      data-beside-edge
      role="separator"
      tabIndex={0}
      aria-orientation="vertical"
      aria-label="Width of the page beside"
      aria-valuemin={LEAST}
      aria-valuemax={MOST}
      aria-valuenow={Math.round(share)}
      className="outline-none"
      onKeyDown={onKeyDown}
      onPointerDown={(event) => {
        if (event.button !== 0) return;
        event.preventDefault();
        event.currentTarget.setPointerCapture(event.pointerId);
        event.currentTarget.dataset.moving = "";
        moving.current = event.pointerId;
      }}
      onPointerMove={(event) => {
        if (moving.current !== null) onShare(at(event), false);
      }}
      onPointerUp={drop}
      onPointerCancel={drop}
      onDoubleClick={() => onShare(50, true)}
    />
  );
}

/** `keep`: this is where it was left, not on its way. */
type OnShare = (share: number, keep: boolean) => void;

/**
 * Print is one page's: the half it was asked from (`data-print-beside`,
 * `panes.css`), by the last press or key. The window hears those first and says
 * the page in front; then React says the page beside, also for a sheet opened
 * from it, which is elsewhere in the document.
 */
function usePrintsItself() {
  const last = useRef(false);
  useEffect(() => {
    const root = document.documentElement;
    const front = (event: Event) => {
      /* Ctrl+P with nothing focused says nothing about which. */
      if (event.target !== document.body) last.current = false;
    };
    const print = () => root.toggleAttribute("data-print-beside", last.current);
    const printed = () => root.removeAttribute("data-print-beside");
    window.addEventListener("pointerdown", front, true);
    window.addEventListener("keydown", front, true);
    window.addEventListener("beforeprint", print);
    window.addEventListener("afterprint", printed);
    return () => {
      window.removeEventListener("pointerdown", front, true);
      window.removeEventListener("keydown", front, true);
      window.removeEventListener("beforeprint", print);
      window.removeEventListener("afterprint", printed);
      printed();
    };
  }, []);
  const beside = () => {
    last.current = true;
  };
  return { onPointerDownCapture: beside, onKeyDownCapture: beside };
}

/** A page beside that breaks takes nothing of the one in front with it. */
class Broken extends Component<
  { again: () => void; children: ReactNode },
  { broken: boolean }
> {
  state = { broken: false };
  static getDerivedStateFromError() {
    return { broken: true };
  }
  render() {
    if (!this.state.broken) return this.props.children;
    return (
      <EmptyState
        title="Something went wrong"
        message="This page couldn’t be shown here."
        action={
          <Button
            type="button"
            variant="outline"
            className="min-h-11"
            onClick={this.props.again}
          >
            Try again
          </Button>
        }
      />
    );
  }
}

const BAR_BUTTON = "size-9 shrink-0 pointer-coarse:size-11";

function Frame({
  address,
  front,
  Page,
}: BesidePageProps & { Page: ComponentType<BesidePageProps> }) {
  const router = useRouter();
  const keeper = usePageKeeper();
  const frame = useRef<HTMLElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const [over, setOver] = useState<HTMLElement | null>(null);
  const [title, setTitle] = useState("");
  /* The pages gone through here; the last is the one Back shows. */
  const [behind, setBehind] = useState<string[]>([]);
  /* Each page opened starts from its address. After that the address follows
   * the page (a pick, its cook view), which doesn't start it over. */
  const [opened, setOpened] = useState({ address, times: 0 });
  const [own, setOwn] = useState(() => bare(address));
  const [kept] = useState(() => new Map<string, Keeper>());

  const show = (next: string, back: string[]) => {
    setBehind(back);
    setOpened(({ times }) => ({ address: next, times: times + 1 }));
    setOwn(bare(next));
    openBeside(next);
    scroller.current?.scrollTo(0, 0);
  };
  /* Not from here: the page in front moved, and has another beside it. */
  if (bare(address) !== own) {
    setOwn(bare(address));
    setBehind([]);
    setOpened(({ times }) => ({ address, times: times + 1 }));
  }

  const onClick = useEffectEvent((event: MouseEvent) => {
    const link = plainLink(event);
    if (!link) return;
    const mine = Boolean(frame.current?.contains(link));
    /* A place on the page beside: the address bar is the other's. */
    if (mine && link.getAttribute("href")?.startsWith("#")) {
      event.preventDefault();
      const id = decodeURIComponent(link.hash.slice(1));
      const place = [...(frame.current?.querySelectorAll("[id]") ?? [])].find(
        (each) => each.id === id,
      );
      place?.scrollIntoView();
      if (place instanceof HTMLElement) place.focus({ preventScroll: true });
      return;
    }
    if (!mine && !link.closest("[data-page-slot]")) return;
    if (!goesBeside(window.location.pathname, link.pathname)) return;
    /* Next's `<Link>` leaves a click alone once it is cancelled. */
    event.preventDefault();
    const next = pathOf(link);
    const now = besideNow();
    show(next, now && now !== next ? [...behind, now].slice(-20) : behind);
  });
  useEffect(() => {
    const listen = (event: MouseEvent) => onClick(event);
    window.addEventListener("click", listen, true);
    return () => window.removeEventListener("click", listen, true);
  }, []);

  const path = bare(opened.address);
  const pane = useMemo<Pane>(
    () => ({
      read: () => new URL(besideNow(), window.location.origin),
      replace(to) {
        setOwn(to.pathname);
        openBeside(pathOf(to));
      },
      search: new URL(opened.address, "http://pane").search,
      frame: over,
      title: setTitle,
    }),
    [opened, over],
  );
  const pageKeeper = useMemo(() => {
    if (!keeper) return null;
    const page = kept.get(path) ?? memoryKeeper();
    kept.set(path, page);
    return { ...keeper, page };
  }, [keeper, kept, path]);

  const prints = usePrintsItself();
  const picked = opened.address !== NOTHING_YET;
  const other = front === "plan" ? "recipe" : "plan";
  const name = picked ? title : `Pick a ${other}`;
  return (
    <section
      {...prints}
      ref={frame}
      data-beside
      data-testid="beside"
      aria-label="Page beside"
    >
      <BesideEdge />
      <div
        data-beside-bar
        className="flex min-h-12 items-center gap-1 border-b border-border bg-card px-2 py-1"
      >
        {behind.length > 0 ? (
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className={BAR_BUTTON}
            aria-label="Back to the one before"
            title="Back to the one before"
            onClick={() => show(behind.at(-1)!, behind.slice(0, -1))}
          >
            <ArrowLeftIcon aria-hidden="true" />
          </Button>
        ) : null}
        <p
          role="status"
          data-testid="beside-title"
          className="m-0 min-w-0 flex-1 truncate px-2 text-sm font-medium"
        >
          {name}
        </p>
        {picked ? (
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className={BAR_BUTTON}
            aria-label="Swap sides"
            title="Swap sides"
            /* The shell puts the page in front beside it (`besideAfter`). */
            onClick={() => router.push(besideNow())}
          >
            <ArrowLeftRightIcon aria-hidden="true" />
          </Button>
        ) : null}
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className={BAR_BUTTON}
          aria-label="Close the page beside"
          title="Close"
          onClick={() => {
            /* This button goes; the one that opens it again stays. */
            document
              .querySelector<HTMLElement>("[data-beside-toggle]")
              ?.focus();
            closeBeside();
          }}
        >
          <XIcon aria-hidden="true" />
        </Button>
      </div>
      <div ref={scroller} data-pane data-testid="beside-page">
        <PaneContext value={pane}>
          <PageKeeperContext value={pageKeeper}>
            <Broken
              key={`${opened.times} ${path}`}
              again={() => show(opened.address, behind)}
            >
              <Page address={opened.address} front={front} />
            </Broken>
          </PageKeeperContext>
        </PaneContext>
      </div>
      <div ref={setOver} data-pane data-beside-over />
    </section>
  );
}

function BesideEdge() {
  const [share, onShare] = useShare();
  return <Edge share={share} onShare={onShare} />;
}

const SHARE = "--beside-width";
const setShare = (share: number) =>
  document.documentElement.style.setProperty(SHARE, `${share}%`);

/** How much of the window the page beside has, kept on this device. */
function useShare(): [number, OnShare] {
  const [kept, keep] = useAppState(besideShare);
  return [
    kept ?? 50,
    (share, done) => {
      setShare(share);
      if (done) keep(Math.round(share));
    },
  ];
}

/**
 * The page in front, and the one beside it when there is one
 * (`docs/side-by-side.md`). The page in front never moves in the document, so
 * opening and closing the other loses nothing of it: its wrapper has no box of
 * its own until there are two.
 */
export function SideBySide({
  Page,
  children,
}: {
  Page?: ComponentType<BesidePageProps>;
  children: ReactNode;
}) {
  const pair = useSideBySide();
  const [share] = useShare();
  const beside = (Page && pair?.beside) ?? null;
  const split = beside !== null;
  useLayoutEffect(() => {
    if (!split) return;
    const root = document.documentElement;
    setShare(share);
    root.setAttribute("data-side-by-side", "");
    return () => {
      root.removeAttribute("data-side-by-side");
      root.style.removeProperty(SHARE);
    };
  }, [split, share]);
  return (
    <>
      <div data-page-slot data-pane={split ? "" : undefined}>
        {children}
      </div>
      {Page && pair && beside !== null ? (
        <Frame key={pair.tab} address={beside} front={pair.front} Page={Page} />
      ) : null}
    </>
  );
}
