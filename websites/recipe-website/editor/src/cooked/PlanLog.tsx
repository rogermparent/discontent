"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { ReactNode } from "react";
import {
  readPlanLog,
  tickPlanRow,
  untickPlanRow,
} from "recipe-editor/controller/actions/cooked";
import type { PlanCooked } from "recipe-website-common/components/GroupDetailPage/types";
import type { LoggedTick } from "recipe-website-common/util/planCooked";

type Log = Omit<PlanCooked, "tick" | "untick"> & { formerSlugs: string[] };

const NOTHING_READ: Log = { before: {}, ticks: {}, formerSlugs: [] };

/**
 * The Made it log for a plan drawn from the library (72a), so a tick on a plan
 * opened beside a recipe is an entry in it, as on the plan's own page. A tick
 * made before the log has come is one too. With the editor out of reach there
 * is no log: the ticks stay on this device, and the page says so.
 */
export function PlanLog({
  slug,
  draw,
}: {
  slug: string;
  draw: (cooked?: PlanCooked) => ReactNode;
}) {
  const client = useQueryClient();
  const queryKey = ["plan-log", slug];
  const { data = NOTHING_READ, isError } = useQuery({
    queryKey,
    async queryFn(): Promise<Log> {
      const read = await readPlanLog(slug);
      if ("error" in read) throw new Error(read.error);
      return read;
    },
    /* Another device may tick: read again when it is opened or come back to. */
    staleTime: 0,
    retry: false,
    networkMode: "always",
  });
  if (isError) return draw();

  /** The rows as they are once a write is in, then as the log has them. */
  const now = (next: (rows: LoggedTick[]) => LoggedTick[]) => {
    client.setQueryData<Log>(queryKey, (was = NOTHING_READ) => ({
      ...was,
      ticks: { ...was.ticks, [slug]: next(was.ticks[slug] ?? []) },
    }));
    void client.invalidateQueries({ queryKey });
  };
  return draw({
    before: data.before,
    ticks: data.ticks,
    async tick(tick, date) {
      const answer = await tickPlanRow(slug, tick, date);
      if ("ok" in answer) now((rows) => [...rows, tick]);
      return answer;
    },
    async untick(tick) {
      const answer = await untickPlanRow(slug, data.formerSlugs, tick);
      if ("ok" in answer) {
        now((rows) => (tick ? rows.filter(({ row }) => row !== tick.row) : []));
      }
      return answer;
    },
  });
}
