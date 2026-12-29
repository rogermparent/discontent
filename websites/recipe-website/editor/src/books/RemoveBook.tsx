"use client";

import { useRouter } from "next/navigation";
import { ConfirmDeleteButton } from "@discontent/component-library/components/ConfirmDelete";
import { removeBookAction } from "recipe-editor/controller/actions/books";
import { useBookWrite } from "./useBookWrite";
import { WriteNote } from "./WriteNote";

export function RemoveBook({ id, title }: { id: string; title: string }) {
  const router = useRouter();
  const { error, run } = useBookWrite();
  return (
    <div className="flex flex-row flex-wrap items-center gap-3">
      <ConfirmDeleteButton
        itemLabel="book"
        triggerLabel="Remove from the shelf"
        title={`Remove “${title}”?`}
        description="Its index lines go with it. The change can be undone from Sync & upkeep."
        onConfirm={() => {
          void run(() => removeBookAction(id)).then((answer) => {
            if (answer) router.push("/books");
          });
        }}
      />
      <WriteNote error={error} />
    </div>
  );
}
