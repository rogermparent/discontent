/**
 * The curator's track record (R34; 71g): of the changes it held for a
 * person, how many they kept as they were, changed first, or skipped — by
 * kind, by month, and after the runs themselves are pruned.
 *
 * - **Kept**: saved as it was held. **Changed**: saved, but not as held: some
 *   recipes of a tagging unticked, a plan given another name, "Import as …",
 *   or a Replace saved as a new plan or list instead. **Skipped**: turned
 *   down. **On its own**: imported by the curator itself from a preferred
 *   source, which no one was asked about. **Not saved**: tried and failed, so
 *   it says nothing of the person's mind; a retry that works counts then.
 * - **One change, one count.** Replace and its "Save as new" are one, and so
 *   are the versions of a plan a follow-up made again: saving one is not
 *   skipping the others. What waits undecided counts nowhere, and neither does
 *   a run removed before anyone looked.
 * - **What it can't see**: a recipe edited or deleted after it was saved. Kept
 *   means saved as proposed, not that it was good.
 *
 * It is a small file beside the runs, `curator-record.json`, written as each
 * Save lands (`review.ts`, `autoApprove.ts`), as the Claude ledger is
 * (`claudeLedger.ts`): counts by month, and the last `RECORD_RECENT` calls so
 * that one decided again moves rather than counts twice. The first write
 * starts from the runs still kept. No names, no words of an ask. A failure
 * here is warned and never fails a Save.
 */
import { readFile, rename } from "node:fs/promises";
import path from "node:path";
import { writeJsonAtomic } from "@discontent/cms/fs/atomicWrite";
import { jobsDirectory } from "../jobs/location";
import { monthKey } from "../jobs/claudeLedger";
import { withLedgerLock } from "../jobs/ledgerLock";
import { listJobs } from "../jobs/store";
import {
  alternativePairs,
  heldCalls,
  supersedeGroups,
  type HeldCall,
  type HeldDecision,
} from "./held";
import { readDecisions } from "./reviewStore";
import {
  RECORD_KINDS,
  RECORD_VERDICTS,
  type RecordCounts,
  type RecordKind,
  type RecordVerdict,
  type TrackRecord,
} from "./trackRecordWords";
import { readTranscriptText, transcriptRecords } from "./transcript";

export const TRACK_RECORD_FILE = "curator-record.json";
const LOCK_FILE = "curator-record.lock";
const LOCK_WAIT_MS = 10_000;
/** Calls remembered, so one decided again moves its count. */
export const RECORD_RECENT = 2_000;

type MonthCounts = Partial<Record<RecordKind, RecordCounts>>;

interface RecordFile {
  v: 1;
  /** Epoch ms of the oldest decision counted. */
  since?: number;
  months: Record<string, MonthCounts>;
  /** `<job>:<call>` → month, kind, verdict; the oldest first. */
  calls: Record<string, [string, RecordKind, RecordVerdict]>;
}

function isObject(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

/** What kind of change a held call is, for the count. */
export function recordKind(call: Pick<HeldCall, "tool" | "held">): RecordKind {
  const { tool } = call;
  if (tool === "recipe_import" || tool === "recipe_create") return "recipes";
  if (tool === "recipe_update" && call.held.expectRecipe) return "ready";
  if (tool.startsWith("group_")) return "plans";
  if (tool.startsWith("term_")) return "tags";
  if (tool.startsWith("shopping_")) return "shopping";
  if (tool.startsWith("inventory_")) return "shelf";
  if (tool === "feature" || tool === "unfeature") return "homepage";
  return "other";
}

const listOf = (value: unknown, key: string): unknown[] => {
  const list = isObject(value) ? value[key] : undefined;
  return Array.isArray(list) ? list : [];
};
const nameOf = (input: unknown): unknown =>
  isObject(input) && isObject(input.group) ? input.group.name : undefined;

/** How one decided call went, on its own. */
function verdictOf(
  call: HeldCall,
  decision: HeldDecision | undefined,
): RecordVerdict | undefined {
  if (!decision) return undefined;
  if (decision.state === "discarded") return "skipped";
  if (decision.state === "failed") return "failed";
  if (decision.state !== "applied") return undefined;
  if (decision.auto) return "auto";
  if (decision.chosen) return "changed";
  /* The input it ran with, when it is not the one held: only what a person
   * does to it counts (a slug moved because another took it does not). */
  if (decision.input === undefined) return "kept";
  if (call.tool === "term_assign") {
    return ["add", "remove"].some(
      (key) =>
        listOf(decision.input, key).length < listOf(call.input, key).length,
    )
      ? "changed"
      : "kept";
  }
  if (call.tool === "group_create") {
    return nameOf(decision.input) !== nameOf(call.input) ? "changed" : "kept";
  }
  return "kept";
}

/** Which verdict stands for several calls that are one change. */
const STRONGEST: readonly RecordVerdict[] = [
  "auto",
  "kept",
  "changed",
  "failed",
  "skipped",
];

/**
 * Each held call's count: its kind, verdict and when; no verdict for one that
 * counts nowhere (undecided, or standing with another that does).
 */
export function recordVerdicts(
  calls: readonly HeldCall[],
  decisions: ReadonlyMap<string, HeldDecision>,
): { key: string; kind: RecordKind; verdict?: RecordVerdict; at: number }[] {
  const pairs = alternativePairs(calls);
  const versions = supersedeGroups(calls);
  const byId = new Map(calls.map((call) => [call.id, call]));
  const done = new Set<string>();
  const out: ReturnType<typeof recordVerdicts> = [];
  for (const call of calls) {
    if (done.has(call.id)) continue;
    /* The change's calls: its versions, and each one's other choice. */
    const ids = new Set<string>([call.id]);
    for (const id of ids) {
      const other = pairs.get(id);
      if (other && byId.has(other)) ids.add(other);
      for (const version of versions.get(id) ?? []) ids.add(version);
    }
    const members = [...ids].flatMap((id) => byId.get(id) ?? []);
    for (const member of members) done.add(member.id);
    const verdicts = members.flatMap((member) => {
      const decision = decisions.get(member.id);
      const own = verdictOf(member, decision);
      if (!own) return [];
      /* "Save as a new plan" instead of its Replace: kept, but changed. */
      const verdict =
        own === "kept" && member.held.alternativeTo ? "changed" : own;
      return [{ member, verdict, at: decision!.at }];
    });
    /* One still waits and nothing was saved: not decided yet. */
    const waiting = members.some((member) => !decisions.has(member.id));
    const best = [...verdicts].sort(
      (a, b) => STRONGEST.indexOf(a.verdict) - STRONGEST.indexOf(b.verdict),
    )[0];
    const counts =
      best && !(waiting && best.verdict === "skipped") ? best : undefined;
    /* A run removed since took its decisions along: what was counted of it
     * stays counted. */
    if (
      !counts &&
      members.some((member) => decisions.get(member.id)?.state === "expired")
    ) {
      continue;
    }
    for (const member of members) {
      const isIt = member === (counts?.member ?? members[0]);
      out.push({
        key: `${member.job}:${member.id}`,
        kind: recordKind(member),
        ...(isIt && counts ? { verdict: counts.verdict } : {}),
        at: counts?.at ?? 0,
      });
    }
  }
  return out;
}

function checked(raw: unknown): RecordFile | undefined {
  if (!isObject(raw) || raw.v !== 1) return undefined;
  const months: RecordFile["months"] = {};
  for (const [month, value] of Object.entries(
    isObject(raw.months) ? raw.months : {},
  )) {
    if (!/^\d{4}-\d{2}$/.test(month) || !isObject(value)) continue;
    const counts: MonthCounts = {};
    for (const kind of RECORD_KINDS) {
      const entry = value[kind];
      if (!isObject(entry)) continue;
      const own: RecordCounts = {};
      for (const verdict of RECORD_VERDICTS) {
        const n = entry[verdict];
        if (typeof n === "number" && Number.isInteger(n) && n > 0) {
          own[verdict] = n;
        }
      }
      counts[kind] = own;
    }
    months[month] = counts;
  }
  const calls: RecordFile["calls"] = {};
  for (const [key, value] of Object.entries(
    isObject(raw.calls) ? raw.calls : {},
  )) {
    if (
      Array.isArray(value) &&
      typeof value[0] === "string" &&
      RECORD_KINDS.includes(value[1] as RecordKind) &&
      RECORD_VERDICTS.includes(value[2] as RecordVerdict)
    ) {
      calls[key] = [
        value[0],
        value[1],
        value[2],
      ] as RecordFile["calls"][string];
    }
  }
  return {
    v: 1,
    ...(typeof raw.since === "number" ? { since: raw.since } : {}),
    months,
    calls,
  };
}

/** `ms`'s day (YYYY-MM-DD) in this machine's own time zone, as `monthKey`. */
const dayKey = (ms: number) =>
  `${monthKey(ms)}-${String(new Date(ms).getDate()).padStart(2, "0")}`;

const filePath = (dir: string) => path.join(dir, TRACK_RECORD_FILE);

/** The file as found, or why it can't be read. */
async function load(
  dir: string,
): Promise<{ file: RecordFile } | { missing: true } | { bad: string }> {
  try {
    const file = checked(
      JSON.parse(
        await readFile(/*turbopackIgnore: true*/ filePath(dir), "utf8"),
      ),
    );
    return file ? { file } : { bad: "not a version 1 record" };
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "ENOENT"
      ? { missing: true }
      : { bad: error instanceof Error ? error.message : String(error) };
  }
}

/** Lay `verdicts` over the file: a call counted before moves. */
function count(
  file: RecordFile,
  verdicts: ReturnType<typeof recordVerdicts>,
): boolean {
  let moved = false;
  for (const { key, kind, verdict, at } of verdicts) {
    const before = file.calls[key];
    const month = monthKey(at);
    if (before) {
      if (verdict && before[2] === verdict && before[1] === kind) continue;
      const counts = file.months[before[0]]?.[before[1]];
      if (counts) {
        const left = (counts[before[2]] ?? 0) - 1;
        if (left > 0) counts[before[2]] = left;
        else delete counts[before[2]];
      }
      delete file.calls[key];
      moved = true;
    }
    if (!verdict) continue;
    const counts = ((file.months[month] ??= {})[kind] ??= {});
    counts[verdict] = (counts[verdict] ?? 0) + 1;
    file.calls[key] = [month, kind, verdict];
    file.since = Math.min(file.since ?? at, at);
    moved = true;
  }
  return moved;
}

/** The runs still kept, counted, oldest first (a later run settles an earlier plan). */
async function fromKeptRuns(dir: string): Promise<RecordFile> {
  const file: RecordFile = { v: 1, months: {}, calls: {} };
  const jobs = (await listJobs(dir).catch(() => []))
    .filter((job) => job.kind === "agent")
    .sort((a, b) => a.queuedAt - b.queuedAt);
  for (const job of jobs) {
    try {
      const text = await readTranscriptText(dir, job.id);
      if (!text) continue;
      const calls = heldCalls(transcriptRecords(text));
      if (calls.length === 0) continue;
      count(file, recordVerdicts(calls, await readDecisions(dir, calls)));
    } catch {
      /* One unreadable run counts for nothing. */
    }
  }
  return file;
}

/**
 * Count what `calls` (a conversation's held calls) stand at now. Never
 * throws: the record is a nicety beside the Save it follows.
 */
export async function noteTrackRecord(
  dir: string,
  calls: readonly HeldCall[],
): Promise<void> {
  if (calls.length === 0) return;
  try {
    await withLedgerLock(
      dir,
      { file: LOCK_FILE, op: "curator record", waitMs: LOCK_WAIT_MS },
      async () => {
        const found = await load(dir);
        if ("bad" in found) {
          /* Set aside, never written over: its earlier months may be saved. */
          const aside = `curator-record.corrupt-${Date.now()}.json`;
          await rename(filePath(dir), path.join(dir, aside));
          console.warn(
            `[curator] the track record was unreadable (${found.bad}); set aside as ${aside}, and counted again from the runs kept`,
          );
        }
        const file = "file" in found ? found.file : await fromKeptRuns(dir);
        const moved = count(
          file,
          recordVerdicts(calls, await readDecisions(dir, calls)),
        );
        if (!moved && "file" in found) return;
        const keys = Object.keys(file.calls);
        for (const key of keys.slice(
          0,
          Math.max(0, keys.length - RECORD_RECENT),
        )) {
          delete file.calls[key];
        }
        await writeJsonAtomic(filePath(dir), file);
      },
    );
  } catch (error) {
    console.warn(
      `[curator] the track record was not updated: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}

/** The record, for `/curator/history`; from the runs kept before its first write. */
export async function readTrackRecord(
  dir: string = jobsDirectory(),
): Promise<TrackRecord> {
  const found = await load(dir);
  if ("bad" in found) {
    console.warn(`[curator] unreadable track record: ${found.bad}`);
  }
  const file = "file" in found ? found.file : await fromKeptRuns(dir);
  return {
    months: Object.entries(file.months)
      .map(([month, kinds]) => ({ month, kinds }))
      .filter(({ kinds }) =>
        Object.values(kinds).some((counts) =>
          Object.values(counts).some((n) => n > 0),
        ),
      )
      .sort((a, b) => (a.month < b.month ? 1 : -1)),
    ...(file.since !== undefined ? { since: dayKey(file.since) } : {}),
  };
}
