import { useState } from "react";

/**
 * The version an edit form sends (`BASE_VERSION_FIELD`): the one it was
 * opened on, whatever newer props a refresh hands it. When a save is refused
 * because the item has changed since, the refusal says so and names the newer
 * version, and that is what the next Submit sends: saving over it is then a
 * choice.
 */
export function useBaseVersion(
  opened: string,
  state: { changed?: { version: string } },
): string {
  const [version, setVersion] = useState(opened);
  const newer = state.changed?.version;
  if (newer !== undefined && newer !== version) setVersion(newer);
  return newer ?? version;
}
