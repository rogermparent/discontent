/**
 * An alert when an import run outside the editor is done: `pnpm recipes
 * import` in a terminal, or an agent's own MCP server. That process has no push
 * keys (`cli/editorEnv.ts` leaves them out), but its job is a file in the jobs
 * directory it shares with the editor (`jobs/store.ts`), so the editor watches
 * for it to end and sends the alert the import would have had here.
 *
 * Only imports, and only those that end while the editor runs: an import that
 * ended while it was down is on `/jobs`. An editor on another machine, or with
 * another `RECIPE_JOBS_DIR`, doesn't see them.
 *
 * A script imports one after another, so those that end within `GATHER_MS` of
 * each other are one alert.
 */
import { watch, type FSWatcher } from "node:fs";
import { mkdir } from "node:fs/promises";
import { processIdentity } from "@discontent/cms/git/fileLock";
import { jobsDirectory } from "../jobs/location";
import { readJobMeta, type JobMeta } from "../jobs/store";
import { alertImportsEnded, importAlert } from "./alerts";

/** How long after an import ended another may join its alert. */
export const GATHER_MS = 15_000;

const META = /^([0-9A-HJKMNP-TV-Z]{26})\.meta\.json$/;

/** Whether another process ran it: this one's own are told as they end. */
function ranElsewhere({ pid, host, pidns }: JobMeta): boolean {
  const self = processIdentity();
  return pid !== self.pid || host !== self.host || pidns !== self.pidns;
}

export interface TerminalImports {
  stop: () => void;
}

/** Watch `dir` for imports other processes finish, from now on. */
export async function watchTerminalImports({
  dir = jobsDirectory(),
  gatherMs = GATHER_MS,
  alert = alertImportsEnded,
}: {
  dir?: string;
  gatherMs?: number;
  alert?: (dir: string, metas: readonly JobMeta[]) => Promise<void>;
} = {}): Promise<TerminalImports> {
  const since = Date.now();
  const told = new Set<string>();
  let ended: JobMeta[] = [];
  let timer: NodeJS.Timeout | undefined;

  const look = async (id: string) => {
    const meta = await readJobMeta(dir, id).catch(() => undefined);
    if (
      !meta ||
      told.has(id) ||
      (meta.endedAt ?? 0) < since ||
      !ranElsewhere(meta) ||
      !importAlert(meta)
    ) {
      return;
    }
    told.add(id);
    ended.push(meta);
    clearTimeout(timer);
    timer = setTimeout(() => {
      const metas = ended;
      ended = [];
      void alert(dir, metas);
    }, gatherMs);
    timer.unref();
  };

  await mkdir(/*turbopackIgnore: true*/ dir, { recursive: true });
  const watcher: FSWatcher = watch(
    /*turbopackIgnore: true*/ dir,
    { persistent: false },
    (_event, name) => {
      const id = META.exec(String(name))?.[1];
      if (id && !told.has(id)) void look(id);
    },
  );
  watcher.on("error", (error) => {
    console.warn(`[push] no more alerts for a terminal's imports: ${error}`);
    watcher.close();
  });
  return {
    stop() {
      clearTimeout(timer);
      watcher.close();
    },
  };
}
