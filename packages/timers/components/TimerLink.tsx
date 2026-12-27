"use client";

import Link from "next/link";
import type { Timer } from "../timer";
import { Countdown } from "./Countdown";

/** A timer on its way, which leads to what it is for. */
export function TimerLink({ timer }: { timer: Timer }) {
  return (
    <Link
      href={timer.url}
      className="border-foreground focus-visible:ring-ring flex min-h-12 min-w-0 flex-1 items-center gap-3 rounded-lg border-2 px-3 outline-none focus-visible:ring-[3px]"
    >
      <span className="min-w-0 flex-1 truncate font-semibold">
        {timer.label}
      </span>
      <span className="shrink-0 text-lg font-bold">
        <Countdown timer={timer} />
      </span>
    </Link>
  );
}
