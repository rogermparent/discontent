"use client";

import { useRouter } from "next/navigation";
import { useId, useState, useTransition } from "react";
import type { BackupState } from "@discontent/cms/git/keepHistory";
import { Button } from "@discontent/component-library/components/ui/button";
import { Input } from "@discontent/component-library/components/ui/input";
import { ActionButton } from "./ActionButton";
import type { PutBackOutcome } from "./PutBackPanel";
import { SavedAt } from "./SavedAt";

export interface BackupActions {
  setBackup(typed: string): Promise<PutBackOutcome>;
  backUp(): Promise<PutBackOutcome>;
  stopBackup(): Promise<PutBackOutcome>;
}

function PlaceForm({
  setBackup,
  start,
  onDone,
}: {
  setBackup: BackupActions["setBackup"];
  start?: string;
  onDone?(): void;
}) {
  const id = useId();
  const router = useRouter();
  const [place, setPlace] = useState(start ?? "");
  const [problem, setProblem] = useState<string>();
  const [pending, startTransition] = useTransition();
  return (
    <form
      className="flex flex-col gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        startTransition(async () => {
          setProblem(undefined);
          const outcome = await setBackup(place).catch(() => ({
            error: "The editor didn't answer. Reload this page to see.",
          }));
          if ("error" in outcome) setProblem(outcome.error);
          else onDone?.();
          router.refresh();
        });
      }}
    >
      <label htmlFor={id} className="text-sm font-semibold">
        Where the copy goes
      </label>
      <Input
        id={id}
        value={place}
        onChange={(event) => setPlace(event.target.value)}
        aria-describedby={`${id}-help`}
        aria-invalid={problem ? true : undefined}
        autoCapitalize="none"
        autoComplete="off"
        spellCheck={false}
        placeholder="/mnt/backup/site"
      />
      <p id={`${id}-help`} className="text-sm">
        A folder on another disk, or the address of an empty private repository.
        Everything kept here is sent there now, and new saves every ten minutes
        while this editor runs.
      </p>
      {problem ? (
        <p
          role="alert"
          className="border-l-2 border-destructive pl-3 text-sm [overflow-wrap:anywhere]"
        >
          {problem}
        </p>
      ) : null}
      <Button
        type="submit"
        className="min-h-10 self-start"
        disabled={pending || place.trim() === ""}
      >
        {pending ? "Sending the first copy…" : "Back up here"}
      </Button>
    </form>
  );
}

const saves = (count: number) => `${count} ${count === 1 ? "save" : "saves"}`;

/** Where the private copy goes, whether it is up to date, and naming one. */
export function BackupPanel({
  backup,
  setBackup,
  backUp,
  stopBackup,
}: BackupActions & { backup?: BackupState }) {
  const [moving, setMoving] = useState(false);
  return (
    <section
      aria-labelledby="backup-heading"
      className="flex flex-col gap-3 rounded-lg border border-border bg-card p-4"
      data-testid="backup"
    >
      <h2 id="backup-heading" className="text-lg font-semibold">
        Backup
      </h2>
      {backup ? (
        <>
          <p>
            {backup.waiting > 0 ? (
              `${saves(backup.waiting)} not backed up yet.`
            ) : backup.sentAt ? (
              <>
                Everything is backed up, last sent{" "}
                <SavedAt at={backup.sentAt} />.
              </>
            ) : (
              "Everything is backed up."
            )}
          </p>
          <p className="text-sm [overflow-wrap:anywhere]">
            To <span className="font-mono">{backup.address}</span>
          </p>
          {backup.problem ? (
            <p className="border-l-2 border-destructive pl-3 text-sm [overflow-wrap:anywhere]">
              The last try didn&apos;t get there. {backup.problem}
            </p>
          ) : null}
          {backup.sameDisk ? (
            <p className="border-l-2 border-destructive pl-3 text-sm">
              This folder is on the same disk as the site, so a broken disk
              takes both. Pick one on another disk.
            </p>
          ) : null}
          <div className="flex flex-wrap items-start gap-2">
            <ActionButton
              action={backUp}
              pendingLabel="Backing up…"
              className="min-h-10"
            >
              Back up now
            </ActionButton>
            <Button
              type="button"
              variant="outline"
              className="min-h-10"
              aria-expanded={moving}
              onClick={() => setMoving(!moving)}
            >
              Change the place
            </Button>
            <ActionButton
              action={stopBackup}
              pendingLabel="Stopping…"
              variant="outline"
              className="min-h-10"
            >
              Stop backing up
            </ActionButton>
          </div>
          {moving ? (
            <PlaceForm setBackup={setBackup} onDone={() => setMoving(false)} />
          ) : null}
        </>
      ) : (
        <>
          <p>This computer has the only copy.</p>
          <PlaceForm setBackup={setBackup} />
        </>
      )}
    </section>
  );
}
