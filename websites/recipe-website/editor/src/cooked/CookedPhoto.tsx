"use client";

/* eslint-disable @next/next/no-img-element */
import {
  DialogContent,
  DialogDescription,
  DialogRoot,
  DialogTitle,
  DialogTrigger,
} from "@discontent/component-library/components/ui/dialog";
import { cn } from "@discontent/component-library/lib/utils";
import { cookedPhotoHref } from "recipe-website-common/util/cookedEntry";

/**
 * The cook's photo of one cooking (72c): its small square, which opens the
 * whole picture. Served to the signed-in cook only.
 */
export function CookedPhoto({
  photo,
  title,
  day,
  className,
}: {
  photo: string;
  /** The dish. */
  title: string;
  day: string;
  className?: string;
}) {
  return (
    <DialogRoot>
      <DialogTrigger
        aria-label={`Your photo of ${title}, ${day}`}
        data-testid="cooked-photo"
        className={cn(
          "block shrink-0 overflow-hidden rounded-md bg-muted focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50",
          className,
        )}
      >
        <img
          src={cookedPhotoHref(photo, true)}
          alt=""
          loading="lazy"
          className="size-full object-cover"
        />
      </DialogTrigger>
      <DialogContent className="max-h-dvh max-w-3xl gap-3 overflow-y-auto p-3 sm:p-4">
        <img
          src={cookedPhotoHref(photo)}
          alt={`${title}, as you made it`}
          className="max-h-[75dvh] w-full rounded-md object-contain"
        />
        <div className="pr-8">
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{day}</DialogDescription>
        </div>
      </DialogContent>
    </DialogRoot>
  );
}
