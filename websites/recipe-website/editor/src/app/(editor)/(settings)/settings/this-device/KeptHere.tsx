"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { Button } from "@discontent/component-library/components/ui/button";
import { plural } from "recipe-website-common/controller/tagBoardPage";
import {
  readKept,
  readRoom,
  type Kept,
  type KeptKind,
  type Room,
} from "@/taken/keptHere";
import {
  fetchLibrary,
  leavePlan,
  takePlan,
  type TakenPlan,
} from "@/taken/taken";
import { useTaken } from "@/taken/useTaken";
import { asOfLabel, holdsLabel, sizeLabel, whyLabel } from "@/taken/words";
import { SettingsCard } from "../../SettingsCard";

const quietText = "text-sm text-muted-foreground";

/** "kept Dec 20, 8:10 AM to Dec 24, 6:02 PM", or the one time there is. */
function keptWhen({ oldest, newest }: KeptKind): string {
  if (oldest === null || newest === null) return "";
  const first = asOfLabel(oldest);
  const last = asOfLabel(newest);
  return first === last ? `kept ${last}` : `kept ${first} to ${last}`;
}

/** One kind of thing kept here: its name, what it is, how big. */
function Kind({
  name,
  what,
  bytes,
}: {
  name: string;
  what: string;
  bytes: number;
}) {
  return (
    <li className="flex items-baseline justify-between gap-4 border-b border-border py-3 last:border-b-0">
      <div className="min-w-0">
        <p className="font-medium">{name}</p>
        <p className={quietText}>{what}</p>
      </div>
      <span className="shrink-0 font-mono text-sm tabular-nums">
        {bytes > 0 ? sizeLabel(bytes) : "none"}
      </span>
    </li>
  );
}

function Plan({ plan }: { plan: TakenPlan }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const update = async () => {
    setBusy(true);
    setError("");
    const answer = await takePlan(plan.slug, plan.list).catch(
      () => "away" as const,
    );
    setBusy(false);
    if (answer === "away") setError("The editor isn’t answering.");
    if (answer === "missing") setError("The editor has no such plan any more.");
  };
  const taking = plan.state === "taking" || busy;
  return (
    <li
      className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-border py-3 last:border-b-0"
      data-testid="taken-plan"
    >
      <div className="min-w-0 flex-1 basis-56">
        <Link
          href={`/group/${plan.slug}`}
          className="font-medium underline-offset-4 hover:underline"
        >
          {plan.name}
        </Link>
        <p className={quietText}>
          {taking
            ? "Getting it ready…"
            : plan.state === "ready"
              ? `Ready: ${holdsLabel(plan)}. As of ${asOfLabel(plan.from)}.`
              : `Not all here yet. ${whyLabel(plan)}`}
        </p>
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
      </div>
      {plan.bytes > 0 && (
        <span className="font-mono text-sm tabular-nums">
          {sizeLabel(plan.bytes)}
        </span>
      )}
      <div className="flex gap-1">
        <Button
          type="button"
          variant="ghost"
          className="min-h-11"
          disabled={taking}
          aria-label={`Update ${plan.name}`}
          onClick={() => void update()}
        >
          Update
        </Button>
        <Button
          type="button"
          variant="ghost"
          className="min-h-11"
          aria-label={`Remove ${plan.name} from this device`}
          onClick={() => void leavePlan(plan.slug)}
        >
          Remove
        </Button>
      </div>
    </li>
  );
}

/** Whether these are brought up to date with the app closed. */
function overnightLabel({ overnight, refreshed }: Kept): string {
  if (overnight === "never") {
    return "They are brought up to date when you open the app. This browser can’t do it with the app closed.";
  }
  if (overnight === "tab") {
    return "They are brought up to date when you open the app. Install it, and the browser does it with the app closed too.";
  }
  const last =
    refreshed === null
      ? "It hasn’t yet."
      : `The last time was ${asOfLabel(refreshed)}.`;
  return `With the app closed, the browser brings them up to date about once a day, at a time it picks, when this device is on your home network. ${last}`;
}

/** Whether the browser promised to leave what is kept here alone. */
function Promised({ room, onAsk }: { room: Room; onAsk: () => void }) {
  const [asked, setAsked] = useState(false);
  if (room.promised === undefined) return null;
  if (room.promised) {
    return (
      <p>This browser promised not to clear it when the device runs low.</p>
    );
  }
  return (
    <div className="flex flex-col items-start gap-2">
      <p>
        The browser may clear all of it when the device runs low on space.
        {asked &&
          " It said no for now. It decides by how much you use the app, and installing it helps."}
      </p>
      {!asked && (
        <Button
          type="button"
          variant="outline"
          className="min-h-11"
          onClick={() =>
            void navigator.storage
              .persist()
              .catch(() => false)
              .then(() => {
                setAsked(true);
                onAsk();
              })
          }
        >
          Ask it not to
        </Button>
      )}
    </div>
  );
}

/**
 * Settings › On this device. Everything here is this browser's: the server
 * knows none of it, so the page fills in once the worker has counted.
 */
export function KeptHere() {
  const plans = useTaken();
  const [here, setHere] = useState<Kept | null>();
  const [room, setRoom] = useState<Room>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const look = useCallback(async () => {
    const [kept, space] = await Promise.all([readKept(), readRoom()]);
    setHere(kept ?? null);
    setRoom(space);
  }, []);
  /* A plan taken, finished or let go changes the sizes under it. */
  const settled = plans
    ?.filter(({ state }) => state !== "taking")
    .map(({ slug, bytes, from }) => `${slug}:${bytes}:${from}`)
    .join();
  useEffect(() => {
    let gone = false;
    void Promise.all([readKept(), readRoom()]).then(([kept, space]) => {
      if (gone) return;
      setHere(kept ?? null);
      setRoom(space);
    });
    return () => {
      gone = true;
    };
  }, [settled]);

  const refresh = async () => {
    setBusy(true);
    setError("");
    const came = await fetchLibrary().catch(() => false);
    if (!came) setError("The editor isn’t answering, so this is what you had.");
    await look();
    setBusy(false);
  };

  if (here === undefined) {
    return (
      <p role="status" className="text-muted-foreground">
        Counting what is here…
      </p>
    );
  }
  if (here === null) {
    return (
      <SettingsCard title="Nothing is kept here">
        <p data-testid="kept-nothing">
          This browser doesn’t keep the app for when the editor is out of reach.
          Open the editor at its https address, where you can install it, and
          look here again.
        </p>
      </SettingsCard>
    );
  }
  const { library, saved, search, pages, files, shell } = here.kinds;
  return (
    <div className="flex flex-col gap-6" data-testid="kept-here">
      <SettingsCard
        title="Plans you take along"
        description="“Take it with me” on a meal plan keeps its recipes, their photos and its shopping list here."
      >
        {plans && plans.length > 0 ? (
          <ul className="flex flex-col">
            {plans.map((plan) => (
              <Plan key={plan.slug} plan={plan} />
            ))}
          </ul>
        ) : (
          <p className={quietText}>
            None yet. Open one from{" "}
            <Link href="/groups" className="underline underline-offset-4">
              Plans
            </Link>
            .
          </p>
        )}
      </SettingsCard>
      <SettingsCard
        title="What else is here"
        description="The app keeps these by itself, for when the editor can’t be reached."
      >
        <ul className="flex flex-col">
          <Kind
            name="Every recipe and plan, without photos"
            what={
              library.count > 0 && library.newest
                ? `${plural(library.count, "recipe")}, as of ${asOfLabel(library.newest)}`
                : "Not fetched yet"
            }
            bytes={library.bytes}
          />
          <Kind
            name="Saved recipes, with photos"
            what={
              saved.count > 0
                ? `${plural(saved.count, "recipe")}, ${keptWhen(saved)}`
                : "The recipes you save come here"
            }
            bytes={saved.bytes}
          />
          <Kind
            name="Pages you opened"
            what={
              pages.count > 0
                ? `${plural(pages.count, "page")}, ${keptWhen(pages)}`
                : "None yet"
            }
            bytes={pages.bytes}
          />
          <Kind
            name="Search"
            what={
              search.count > 0 ? `Its index, ${keptWhen(search)}` : "None yet"
            }
            bytes={search.bytes}
          />
          <Kind
            name="The app itself"
            what="So it opens with no connection"
            bytes={files.bytes + shell.bytes}
          />
        </ul>
        <p className={`mt-4 ${quietText}`} data-testid="kept-overnight">
          {overnightLabel(here)}
        </p>
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <Button
            type="button"
            variant="outline"
            className="min-h-11"
            disabled={busy}
            onClick={() => void refresh()}
          >
            {busy ? "Getting the newest…" : "Get the newest recipes now"}
          </Button>
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
        </div>
      </SettingsCard>
      <SettingsCard title="Room">
        <div className="flex flex-col gap-3">
          {room.used !== undefined && room.allowed !== undefined && (
            <p data-testid="kept-room">
              The app uses{" "}
              <span className="font-medium">{sizeLabel(room.used)}</span> on
              this device, out of about {sizeLabel(room.allowed)} the browser
              allows it.
            </p>
          )}
          <Promised room={room} onAsk={() => void readRoom().then(setRoom)} />
          <p className={quietText}>
            Signing out clears what is on this page from this device.
          </p>
        </div>
      </SettingsCard>
    </div>
  );
}
