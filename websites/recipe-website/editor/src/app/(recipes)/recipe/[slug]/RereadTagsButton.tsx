"use client";

import { useState } from "react";
import { RefreshCw } from "lucide-react";
import { Button } from "@discontent/component-library/components/ui/button";
import { RereadTagsDialog } from "recipe-website-common/components/RereadTags";
import type { RereadTags } from "recipe-website-common/util/rereadTags";
import { useOffline } from "@/pwa/offlineState";

/**
 * 71d: "Re-read tags", beside a recipe's tags. Gone while the editor is out
 * of reach: there is nothing to read them with.
 */
export function RereadTagsButton({
  slug,
  reread,
}: {
  slug: string;
  reread: RereadTags;
}) {
  const [open, setOpen] = useState(false);
  const offline = useOffline();
  if (offline && !open) return null;
  return (
    <>
      <Button
        type="button"
        variant="ghost"
        size="sm"
        onClick={() => setOpen(true)}
        data-testid="reread-tags"
      >
        <RefreshCw aria-hidden />
        Re-read tags
      </Button>
      {open && (
        <RereadTagsDialog
          slugs={[slug]}
          reread={reread}
          onClose={() => setOpen(false)}
        />
      )}
    </>
  );
}
