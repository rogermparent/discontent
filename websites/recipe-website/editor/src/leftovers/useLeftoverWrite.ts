"use client";

import { useCallback } from "react";
import {
  ateLeftover,
  changeLeftover,
  forgetLeftover,
  putAwayLeftover,
  shiftLeftover,
  type LeftoverResult,
} from "recipe-editor/controller/actions/leftovers";
import {
  isKept,
  useAwayAdds,
} from "recipe-website-common/context/AwayAddsContext";
import type { LeftoverAct } from "recipe-website-common/util/leftovers";

/** `kept`: it is on this device, and goes when the editor is back. */
export type LeftoverWritten = LeftoverResult & { kept?: string };

function send(act: LeftoverAct, ...change: [id?: string]) {
  switch (act.act) {
    case "put":
      return putAwayLeftover(act.entry, ...change);
    case "change": {
      const { act: _act, id, ...fields } = act;
      void _act;
      return changeLeftover(id, fields, ...change);
    }
    case "ate":
      return ateLeftover(act.id, act.all, ...change);
    case "move":
      return shiftLeftover(act.id, act.place, act.day, ...change);
    case "remove":
      return forgetLeftover(act.id, ...change);
  }
}

/**
 * Every leftovers button goes through here: the editor's answer, or the change
 * kept on the device while it is out of reach (`docs/away-changes.md`).
 */
export function useLeftoverWrite() {
  const adds = useAwayAdds();
  return useCallback(
    async (name: string, act: LeftoverAct): Promise<LeftoverWritten> => {
      if (!adds) return send(act);
      const answer = await adds.through({ kind: "leftover", name, act }, (id) =>
        send(act, id),
      );
      return isKept(answer) ? { ok: true, kept: answer.kept } : answer;
    },
    [adds],
  );
}
