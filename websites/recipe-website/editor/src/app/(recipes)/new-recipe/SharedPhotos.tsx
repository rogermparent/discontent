"use client";

import { useEffect, useRef, useState } from "react";
import { Button } from "@discontent/component-library/components/ui/button";
import {
  PHOTOS_LOST,
  dropSharedPhotos,
  readSharedPhotos,
  type SharedPhotos,
} from "@/pwa/sharedPhotos";
import { formatDayShort, localDay } from "recipe-website-common/util/holidays";

/** What the note says: photos in Photo, some waiting, or none that came. */
type Found =
  { is: "taken" | "waiting" | "unread"; share: SharedPhotos } | { is: "lost" };

export interface SharedPhotosState {
  found?: Found;
  /** "Use it": what waits goes into Photo. */
  use(): void;
  remove(): void;
  /** An import has them now: they needn't stay on this device. */
  imported(): void;
}

/**
 * Photos another app shared into this one (`docs/share-target.md`), kept on this
 * device by the service worker: the share just made (`id`) goes straight into
 * Photo, and one made earlier and never imported (away from home, say) is
 * offered when the import is opened plain (`look`). Import still starts the
 * reading.
 */
export function useSharedPhotos({
  id,
  look,
  canRead,
  take,
  drop,
}: {
  id?: string;
  look: boolean;
  /** Whether a model here can read a photo. */
  canRead: boolean;
  /** Put these in Photo, and show it; none: only show it. */
  take(files: File[]): void;
  /** Take them out of Photo again. */
  drop(): void;
}): SharedPhotosState {
  const [found, setFound] = useState<Found>();
  const latest = useRef({ canRead, take });
  useEffect(() => {
    latest.current = { canRead, take };
  });
  useEffect(() => {
    if (!id && !look) return;
    let left = false;
    void (
      id === PHOTOS_LOST ? Promise.resolve(undefined) : readSharedPhotos(id)
    ).then((share) => {
      if (left) return;
      const { canRead: reads, take: put } = latest.current;
      if (!share) {
        if (!id) return;
        if (reads) put([]);
        setFound({ is: "lost" });
      } else if (!reads) {
        setFound({ is: "unread", share });
      } else if (id) {
        put(share.files);
        setFound({ is: "taken", share });
      } else {
        setFound({ is: "waiting", share });
      }
    });
    return () => {
      left = true;
    };
  }, [id, look]);

  const forget = () => {
    if (found && "share" in found) void dropSharedPhotos(found.share.id);
    setFound(undefined);
  };
  return {
    found,
    use: () => {
      if (found?.is !== "waiting") return;
      take(found.share.files);
      setFound({ ...found, is: "taken" });
    },
    remove: () => {
      if (found?.is === "taken") drop();
      forget();
    },
    imported: () => {
      if (found?.is === "taken") forget();
    },
  };
}

/** Above Start from, while there is something to say. */
export function SharedPhotosNote({
  found,
  use,
  remove,
}: Pick<SharedPhotosState, "found" | "use" | "remove">) {
  if (!found) return null;
  const count = "share" in found ? found.share.files.length : 1;
  const photos = count === 1 ? "photo" : `${count} photos`;
  const them = count === 1 ? "it" : "them";
  const the = count === 1 ? "The photo" : `The ${count} photos`;
  return (
    <div
      role="status"
      className="flex flex-col items-start gap-2 rounded-r-md border-l-2 border-border bg-muted px-3 py-2.5 text-sm"
      data-testid="shared-photos"
      data-state={found.is}
    >
      {found.is === "taken" ? (
        <p>
          <b className="font-semibold">{the} you shared</b>{" "}
          {count === 1 ? "is" : "are"} in Photo below. Press Import to read{" "}
          {them}.
        </p>
      ) : found.is === "waiting" ? (
        <p>
          <b className="font-semibold">
            {count === 1 ? "A photo" : `${count} photos`} you shared
          </b>{" "}
          on {formatDayShort(localDay(new Date(found.share.at)))}{" "}
          {count === 1 ? "is" : "are"} waiting on this device.
        </p>
      ) : found.is === "unread" ? (
        <p>
          <b className="font-semibold">Nothing here can read a photo yet.</b>{" "}
          The {photos} you shared {count === 1 ? "waits" : "wait"} on this
          device for a week. Set up a model that reads photos, or type the
          recipe in below.
        </p>
      ) : (
        <p>
          <b className="font-semibold">The photo you shared didn’t get here.</b>{" "}
          Pick it in Photo below, or share it again.
        </p>
      )}
      {found.is === "lost" ? null : (
        <div className="flex gap-2">
          {found.is === "waiting" ? (
            <Button type="button" size="sm" className="min-h-11" onClick={use}>
              Use {them}
            </Button>
          ) : null}
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="min-h-11"
            onClick={remove}
          >
            Remove {them}
          </Button>
        </div>
      )}
    </div>
  );
}
