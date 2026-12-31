/**
 * Room on the graphics card for the curator cases (`agent-measure.ts
 * --wait-room`). A local model runs wholly on the card or not at all (63e),
 * so a card a few MB short refuses it, and every case after it (2026-12-30:
 * 143 of 150 runs, for want of 29 MB). Here the model is loaded once before
 * the first case. When it does not fit, what is missing and which programs
 * hold the card is said, and the load is tried again for a while. Out of
 * time, or out of room in the middle, the run ends unscored with
 * `NO_ROOM_EXIT`, which is no verdict on the change.
 *
 * It reads, loads our own model and unloads it: no other program is ever
 * stopped or signalled.
 */
import { execFile } from "node:child_process";
import { readFile, readdir, readlink, realpath } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import {
  DRM_DIR,
  GpuFullError,
  gpuFullMessage,
  SPILL_REFUSAL_MS,
  onGpuLine,
  readOllamaLoaded,
  readVram,
  type GpuFit,
  type LlmConfig,
} from "../controller/llm/client";
import { PROC_DIR } from "../controller/llm/gpuLane";
import { jobContext } from "../controller/jobs/context";

/** `EX_TEMPFAIL`: nothing was measured, for want of room; try again later. */
export const NO_ROOM_EXIT = 75;

/** How often the card is looked at while waiting: two small files. */
export const LOOK_MS = 15_000;

/**
 * A load that spilled is tried again when the card has given back what was
 * missing, else after this long: each try reads the whole model again
 * (about 35 s), so not at every look.
 */
export const RELOAD_MS = 4 * 60_000;

/** How far back the newest load may have begun when its refusal is read. */
const LOAD_TOOK_MS = 2 * 60_000;

/** A drop in the card's use that is worth a try when the shortfall is unknown. */
const SOME_ROOM_BYTES = 16 * 2 ** 20;

/** Runs lost to a full card before the whole measurement is given up. */
export const MAX_LOST_RUNS = 3;

/** A program and the card's memory it holds. */
export interface Holder {
  name: string;
  bytes: number;
}

/** What a load that did not fit says. */
export interface NoRoom {
  model: string;
  /** What was missing, when it is known. */
  missingBytes?: number;
  /** What the loader keeps free beside the model, when its log says. */
  reserveBytes?: number;
  /** Held by everything but the model server's own models, before the load. */
  othersBytes: number;
  holders: Holder[];
  /** The refusal in the client's words. */
  why: string;
}

/** "29 MB", "1.8 GB". */
export function size(bytes: number): string {
  return bytes < 999.5e6
    ? `${Math.round(bytes / 1e6)} MB`
    : `${(bytes / 1e9).toFixed(1)} GB`;
}

/** The card in one line: what is missing, and who holds how much. */
export function noRoomMessage(room: NoRoom): string {
  const short =
    room.missingBytes !== undefined
      ? `${room.model} is ${size(room.missingBytes)} short of fitting on the graphics card${room.reserveBytes ? ` (its server keeps ${size(room.reserveBytes)} free)` : ""}`
      : `${room.model} does not fit on the graphics card (${room.why})`;
  const named = room.holders.reduce((sum, holder) => sum + holder.bytes, 0);
  const rest = room.othersBytes - named;
  const held = [
    ...room.holders.map((holder) => `${holder.name} ${size(holder.bytes)}`),
    ...(rest >= 50e6
      ? [
          `${size(rest)} ${room.holders.length ? "more " : ""}by the desktop itself or programs that can't be read`,
        ]
      : []),
  ];
  return `${short}. ${held.length ? `Holding the card: ${held.join(", ")}.` : "Nothing else was seen holding it."}`;
}

/** The PCI address of the card `readVram` reads: the one with the most memory. */
async function cardAddress(dir: string): Promise<string | undefined> {
  let best: { total: number; card: string } | undefined;
  for (const name of await readdir(dir).catch(() => [])) {
    if (!/^card\d+$/.test(name)) continue;
    const card = path.join(dir, name, "device");
    const total = Number(
      await readFile(path.join(card, "mem_info_vram_total"), "utf8").catch(
        () => "0",
      ),
    );
    if (total > (best?.total ?? 0)) best = { total, card };
  }
  const real = best && (await realpath(best.card).catch(() => undefined));
  const address = real && path.basename(real);
  return address && /^[0-9a-f]{4}:/i.test(address) ? address : undefined;
}

/** `drm-…` keys of one `/proc/<pid>/fdinfo/<fd>`. */
function drmKeys(text: string): Map<string, string> {
  return new Map(
    text
      .split("\n")
      .filter((line) => line.startsWith("drm-"))
      .map((line) => {
        const colon = line.indexOf(":");
        return [line.slice(0, colon), line.slice(colon + 1).trim()] as const;
      }),
  );
}

/** "123 KiB" in bytes. */
function drmBytes(text: string | undefined): number {
  const [, count, unit] = /^(\d+)\s*(KiB|MiB)?$/.exec(text ?? "") ?? [];
  return Number(count ?? 0) * (unit === "MiB" ? 2 ** 20 : unit ? 1024 : 1);
}

/** The program a process is, as its person knows it: its binary's name. */
async function programName(dir: string): Promise<string> {
  const exe = await readlink(path.join(dir, "exe")).catch(() => "");
  const base = path.basename(exe.replace(/ \(deleted\)$/, ""));
  /* Electron apps share a binary; their comm is the app's own more often. */
  if (base && !/^electron\d*$/i.test(base)) return base;
  const comm = await readFile(path.join(dir, "comm"), "utf8").catch(() => "");
  return comm.trim() || base || "a program";
}

/**
 * The programs holding the card, most first, from the kernel's own count for
 * each open handle (`/proc/<pid>/fdinfo`, `drm-usage-stats`). One handle can
 * be open in several processes, so each `drm-client-id` counts once. Another
 * user's processes cannot be read: `noRoomMessage` says what is unaccounted
 * for. Never throws.
 */
export async function gpuHolders({
  proc = process.env.RECIPE_PROC_DIR || PROC_DIR,
  drm = process.env.RECIPE_DRM_DIR || DRM_DIR,
}: { proc?: string; drm?: string } = {}): Promise<Holder[]> {
  const card = await cardAddress(drm);
  const seen = new Set<string>();
  const held = new Map<string, number>();
  const pids = (await readdir(proc).catch(() => []))
    .filter((name) => /^\d+$/.test(name))
    .sort((a, b) => Number(a) - Number(b));
  for (const pid of pids) {
    const dir = path.join(proc, pid);
    let bytes = 0;
    for (const fd of await readdir(path.join(dir, "fdinfo")).catch(() => [])) {
      const keys = drmKeys(
        await readFile(path.join(dir, "fdinfo", fd), "utf8").catch(() => ""),
      );
      const client = keys.get("drm-client-id");
      const pdev = keys.get("drm-pdev");
      if (!client || (card && pdev && pdev !== card)) continue;
      if (seen.has(`${pdev} ${client}`)) continue;
      seen.add(`${pdev} ${client}`);
      bytes += drmBytes(
        keys.get("drm-resident-vram") ?? keys.get("drm-memory-vram"),
      );
    }
    if (!bytes) continue;
    const name = await programName(dir);
    /* The model server's own: unloaded, and never what is in the way. */
    if (/^(ollama|llama-server)/.test(name)) continue;
    held.set(name, (held.get(name) ?? 0) + bytes);
  }
  return [...held]
    .map(([name, bytes]) => ({ name, bytes }))
    .filter((holder) => holder.bytes >= 10e6)
    .sort((a, b) => b.bytes - a.bytes)
    .slice(0, 6);
}

/**
 * How short the last load was, from the model server's log: "cannot meet free
 * memory target of 1939 MiB, need to reduce device memory by 29 MiB". The
 * server's API says only which share landed on the card, in whole layers of
 * hundreds of MB.
 */
export function shortfallIn(
  log: string,
): Pick<NoRoom, "missingBytes" | "reserveBytes"> {
  const last = [
    ...log.matchAll(
      /free memory target of (\d+) MiB, need to reduce device memory by (\d+) MiB/g,
    ),
  ].at(-1);
  return last
    ? {
        reserveBytes: Number(last[1]) * 2 ** 20,
        missingBytes: Number(last[2]) * 2 ** 20,
      }
    : {};
}

/** The model server's log since `since` (epoch ms), as a system or user unit; "" when unreadable. */
async function serverLog(since: number): Promise<string> {
  const read = (scope: string[]) =>
    promisify(execFile)(
      "journalctl",
      [
        ...scope,
        "-u",
        "ollama",
        "-o",
        "cat",
        "--since",
        `@${Math.floor(since / 1000)}`,
      ],
      { timeout: 10_000, maxBuffer: 2 ** 24 },
    ).then(
      ({ stdout }) => stdout,
      () => "",
    );
  return (await read([])) + (await read(["--user"]));
}

/** What the wait does to the machine, swappable for a test. */
export interface RoomDoors {
  /** Load the model with nothing asked; throws `GpuFullError` when it does not fit. */
  load(config: LlmConfig, numCtx: number): Promise<void>;
  /** What everything but the model server's models holds now. */
  others(config: LlmConfig): Promise<number>;
  holders(): Promise<Holder[]>;
  log(since: number): Promise<string>;
  now(): number;
  sleep(ms: number): Promise<void>;
  say(line: string): void;
}

export const ROOM_DOORS: RoomDoors = {
  /* The way every call of the cases loads it, with a call that asks nothing. */
  load: (config, numCtx) =>
    onGpuLine(
      config,
      { job: jobContext(undefined), signal: undefined, numCtx },
      async () => ({ result: undefined }),
    ),
  others: async (config) => {
    const used = (await readVram())?.usedBytes ?? 0;
    const ours = (await readOllamaLoaded(config)) ?? [];
    return Math.max(
      0,
      used - ours.reduce((sum, model) => sum + (model.size_vram ?? 0), 0),
    );
  },
  holders: () => gpuHolders(),
  log: serverLog,
  now: () => Date.now(),
  sleep: (ms) => new Promise((done) => setTimeout(done, ms)),
  say: (line) => console.error(`agent-measure: ${line}`),
};

/** What a refused load says of the shortfall: the log for a spill, else the check's own numbers. */
function shortfall(
  fit: GpuFit,
  log: string,
): Pick<NoRoom, "missingBytes" | "reserveBytes"> {
  if (fit.lane || fit.unplaced) return {};
  if (fit.spill) return shortfallIn(log);
  return fit.neededBytes > fit.freeBytes
    ? { missingBytes: fit.neededBytes - fit.freeBytes }
    : {};
}

/**
 * The room for one measurement. `limitMs` is all the waiting it may do,
 * before the first case and after a loss together, so the queue behind it
 * is held a known time at most.
 */
export function roomFor(
  config: LlmConfig,
  numCtx: number,
  limitMs: number,
  doors: RoomDoors = ROOM_DOORS,
) {
  let left = limitMs;
  let lost = 0;

  /** Wait until the model sits wholly on the card; else what is in the way. */
  async function wait(): Promise<NoRoom | undefined> {
    if (config.api !== "ollama") return undefined;
    const began = doors.now();
    const until = began + left;
    let said = "";
    for (;;) {
      const at = doors.now();
      const othersBytes = await doors.others(config);
      let full: GpuFit;
      try {
        await doors.load(config, numCtx);
        left = Math.max(0, until - doors.now());
        if (said) {
          doors.say(
            `${config.model} fits now, after ${Math.round((doors.now() - began) / 1000)} s`,
          );
        }
        return undefined;
      } catch (error) {
        if (!(error instanceof GpuFullError)) throw error;
        full = error.fit;
      }
      const room: NoRoom = {
        model: config.model,
        ...shortfall(
          full,
          full.spill
            ? await doors.log(at - (full.agoMs ?? 0) - LOAD_TOOK_MS)
            : "",
        ),
        othersBytes,
        holders: await doors.holders(),
        why: gpuFullMessage({ ...full, agoMs: undefined }),
      };
      const words = noRoomMessage(room);
      if (words !== said) {
        doors.say(
          `${words}${left > 0 ? ` Waiting up to ${Math.max(0, Math.round((until - doors.now()) / 60_000))} min for room.` : ""}`,
        );
        said = words;
      }
      const tried = doors.now();
      /* Worth another load? A look costs nothing, a spilled load does. */
      for (;;) {
        if (doors.now() + LOOK_MS > until) {
          left = 0;
          return room;
        }
        await doors.sleep(LOOK_MS);
        if (!full.spill) break;
        const since = doors.now() - tried;
        if (since < SPILL_REFUSAL_MS) continue;
        const freed = othersBytes - (await doors.others(config));
        if (freed >= (room.missingBytes ?? SOME_ROOM_BYTES)) break;
        if (since >= RELOAD_MS) break;
      }
    }
  }

  return {
    wait,
    /** A run the full card stopped: wait for room to do it again, a few times at most. */
    async again(): Promise<NoRoom | undefined> {
      lost += 1;
      if (lost > MAX_LOST_RUNS) {
        const othersBytes = await doors.others(config);
        return {
          model: config.model,
          othersBytes,
          holders: await doors.holders(),
          why: `it lost its place ${lost} times`,
        };
      }
      return wait();
    },
  };
}
