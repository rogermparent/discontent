/**
 * 69n: the jobs' one hook into push — called by `controller/jobs/run.ts`
 * once a job's outcome is written. Without push set up (`pushEnabled`, an
 * environment check) it does nothing and loads nothing; with it, the alerts
 * (`alerts.ts`) run after the job, never in its way: not awaited, never
 * thrown.
 */
import type { JobMeta } from "../jobs/store";
import { pushEnabled } from "./config";

export function announceJobEnded(dir: string, meta: JobMeta): void {
  if (!pushEnabled()) return;
  void import("./alerts")
    .then(({ alertJobEnded }) => alertJobEnded(dir, meta))
    .catch(() => undefined);
}
