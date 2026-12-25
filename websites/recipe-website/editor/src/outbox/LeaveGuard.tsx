"use client";

import { useEffect, useRef, useState } from "react";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@discontent/component-library/components/ui/alert-dialog";
import { Button } from "@discontent/component-library/components/ui/button";
import type { KeptChange } from "recipe-website-common/util/awayChanges";
import { setLeaveGuard } from "./leave";
import { sendOutbox } from "./send";
import { readOutbox } from "./store";
import { changeText, countText } from "./words";

/** Signing out with changes that wait: sent if they can be, else shown. */
export function LeaveGuard({ owner }: { owner: string }) {
  const [waiting, setWaiting] = useState<readonly KeptChange[]>([]);
  const answer = useRef<((leave: boolean) => void) | undefined>(undefined);
  useEffect(
    () =>
      setLeaveGuard(async () => {
        await sendOutbox(owner).catch(() => undefined);
        const left = (await readOutbox()).waiting;
        if (left.length === 0) return true;
        return new Promise((resolve) => {
          /* A second ask while one is open: the first one's answer is no. */
          answer.current?.(false);
          answer.current = resolve;
          setWaiting(left);
        });
      }),
    [owner],
  );
  const finish = (leave: boolean) => {
    answer.current?.(leave);
    answer.current = undefined;
    setWaiting([]);
  };
  const one = waiting.length === 1;
  return (
    <AlertDialog
      open={waiting.length > 0}
      onOpenChange={(open) => {
        if (!open) finish(false);
      }}
    >
      <AlertDialogContent data-testid="outbox-leave">
        <AlertDialogHeader>
          <AlertDialogTitle>
            {countText(waiting.length)} not sent
          </AlertDialogTitle>
          <AlertDialogDescription>
            {one ? "It never" : "They never"} reached the editor. Signing out
            deletes {one ? "it" : "them"} from this device.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <ul className="max-h-48 list-disc overflow-y-auto pl-5 text-sm">
          {waiting.map(({ id, change }) => (
            <li key={id} className="break-words">
              {changeText(change)}
            </li>
          ))}
        </ul>
        <AlertDialogFooter>
          <AlertDialogCancel>Stay signed in</AlertDialogCancel>
          <Button
            type="button"
            variant="destructive"
            onClick={() => finish(true)}
          >
            Sign out anyway
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
