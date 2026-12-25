/**
 * A video's captions as plain cues: when, and what is said. Two formats come
 * back from yt-dlp: YouTube's own `json3`, and WebVTT for the rest. Pure.
 */
export interface CaptionCue {
  /** Seconds from the video's start. */
  start: number;
  text: string;
}

/** "[Music]", "♪": sounds, not words. */
const SOUND_RE = /\[[^\]]*\]|\([^)]*(?:music|applause)[^)]*\)|[♪♫]/gi;

const spoken = (text: string) =>
  text.replace(SOUND_RE, " ").replace(/\s+/g, " ").trim();

/** In order, blanks out. */
function tidy(cues: CaptionCue[]): CaptionCue[] {
  return cues
    .map(({ start, text }) => ({ start, text: spoken(text) }))
    .filter(({ start, text }) => text && Number.isFinite(start) && start >= 0)
    .sort((a, b) => a.start - b.start);
}

/** YouTube's `json3`: events of segments, times in milliseconds. */
export function readJson3(raw: string): CaptionCue[] {
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return [];
  }
  const events = (data as { events?: unknown } | null)?.events;
  if (!Array.isArray(events)) return [];
  return tidy(
    events.flatMap((event): CaptionCue[] => {
      const { tStartMs, segs } = (event ?? {}) as {
        tStartMs?: unknown;
        segs?: unknown;
      };
      if (typeof tStartMs !== "number" || !Array.isArray(segs)) return [];
      const text = segs
        .map((seg) => (seg as { utf8?: unknown } | null)?.utf8)
        .filter((words): words is string => typeof words === "string")
        .join("");
      return [{ start: tStartMs / 1000, text }];
    }),
  );
}

const VTT_TIME_RE =
  /^(?:(\d+):)?(\d{1,2}):(\d{2})[.,](\d{3})\s+-->\s+(?:\d+:)?\d{1,2}:\d{2}[.,]\d{3}/;

/**
 * WebVTT. Automatic captions roll: a cue repeats the line before it, so a
 * line the last cue ended on is read once.
 */
export function readVtt(raw: string): CaptionCue[] {
  const cues: CaptionCue[] = [];
  let last = "";
  for (const block of raw.replace(/\r\n?/g, "\n").split(/\n{2,}/)) {
    const lines = block.split("\n");
    const at = lines.findIndex((line) => VTT_TIME_RE.test(line));
    if (at < 0) continue;
    const [, hours, minutes, seconds, ms] = VTT_TIME_RE.exec(lines[at])!;
    const start =
      Number(hours ?? 0) * 3600 +
      Number(minutes) * 60 +
      Number(seconds) +
      Number(ms) / 1000;
    const said = lines
      .slice(at + 1)
      .map((line) =>
        line
          .replace(/<[^>]*>/g, "")
          .replace(/&nbsp;/g, " ")
          .replace(/&amp;/g, "&")
          .trim(),
      )
      .filter(Boolean);
    if (said.length === 0) continue;
    const fresh = said[0] === last ? said.slice(1) : said;
    last = said.at(-1)!;
    if (fresh.length > 0) cues.push({ start, text: fresh.join(" ") });
  }
  return tidy(cues);
}

/** Cues from a file by its extension; none for a format not read. */
export function readCaptions(raw: string, extension: string): CaptionCue[] {
  if (extension === "json3") return readJson3(raw);
  if (extension === "vtt") return readVtt(raw);
  return [];
}
