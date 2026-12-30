import type { AgentIntent } from "recipe-editor/controller/agent/intents/guess";

/**
 * The curator's jobs (2026-12-26, Roger: "the first screen be that "pick a
 * job" variant and then go into the ask screen"). `/curator` lists them, and
 * each opens the ask at `?job=<id>`, so Back returns to the list.
 *
 * **A job picked decides what kind of ask it is**; the words never do. `ask`
 * is the one with no kind: its words are read (`readAsk`), said, and asked
 * about when they could mean either place.
 */
export const JOB_IDS = [
  "find",
  "mine",
  "plan",
  "have",
  "compare",
  "tidy",
  "ask",
] as const;
export type JobId = (typeof JOB_IDS)[number];

export interface Job {
  id: JobId;
  title: string;
  /** Under its title on the list. */
  hint: string;
  /** Under its title on the ask: where it looks, or what it does. */
  does: string;
  /** What its ask runs as; none for `ask`, whose words are read. */
  intent?: AgentIntent;
}

export const JOBS: readonly Job[] = [
  {
    id: "find",
    title: "Find new recipes online",
    hint: "From the web, ones you don't have",
    does: "This looks on the web, not in your own recipes.",
    intent: "online",
  },
  {
    id: "mine",
    title: "Pick from my recipes",
    hint: "From the ones you already have",
    does: "This looks in your own recipes, not on the web.",
    intent: "mine",
  },
  {
    id: "plan",
    title: "Plan dinners",
    hint: "For a night or a whole week",
    does: "This makes a plan for you to check and save.",
    intent: "plan",
  },
  {
    id: "have",
    title: "Cook what I have",
    hint: "From what's on your shelf",
    does: "This goes by what you have on hand.",
    intent: "pantry",
  },
  {
    id: "compare",
    title: "Compare recipes",
    hint: "What sets your versions of a dish apart",
    does: "Name a dish. I'll find every version you have, and you check them before I compare.",
    intent: "compare",
  },
  {
    id: "tidy",
    title: "Tidy my recipes",
    hint: "Tags, groups and doubles",
    does: "This sorts what you already have.",
    intent: "organize",
  },
  {
    id: "ask",
    title: "Something else",
    hint: "Type it in your own words",
    does: "Say what you need, and I'll say how I read it before you ask.",
  },
];

export function isJobId(value: unknown): value is JobId {
  return (
    typeof value === "string" && (JOB_IDS as readonly string[]).includes(value)
  );
}

export const jobOf = (id: JobId): Job =>
  JOBS.find((job) => job.id === id) ?? JOBS[JOBS.length - 1];

/** The job an intent is, for the switch between the two places. */
export const jobFor = (intent: AgentIntent): JobId =>
  JOBS.find((job) => job.intent === intent)?.id ?? "ask";

/** The list. */
export const JOBS_HREF = "/curator";
export const jobHref = (id: JobId) => `/curator?job=${id}`;

/**
 * Which job the address opens, or none for the list. An ask handed over
 * (`?prompt=`, ⌘K's and the home page's) goes straight to its box.
 */
export function jobFromParams(params: {
  get: (name: string) => string | null;
}): JobId | undefined {
  const job = params.get("job")?.trim();
  if (isJobId(job)) return job;
  return params.get("prompt")?.trim() || params.get("ask")?.trim()
    ? "ask"
    : undefined;
}

/**
 * What a job's own words are sent as. The job is the kind, so its lines are
 * one ask (57a splits an ask of several lines and reads each by itself), and
 * "Cook what I have" says so, or "something warm with noodles" could be read
 * as noodles just bought.
 */
export function jobAsk(
  job: Job & { intent: AgentIntent },
  text: string,
): { prompt: string; intent: AgentIntent } {
  /* A page's address is a page to read, which only the open loop does. */
  if (/\bhttps?:\/\/\S/.test(text)) return { prompt: text, intent: "any" };
  const line = text
    .split(/\s*\n\s*/)
    .map((each) => each.replace(/^(?:[-*•]|\d{1,2}[.)])\s+/, "").trim())
    .filter(Boolean)
    .join(", ")
    .replace(/([:,;]),/g, "$1");
  if (
    job.id === "have" &&
    !/\bwhat (?:can|could) (?:i|we) (?:make|mix|cook|bake)\b/i.test(line)
  ) {
    return { prompt: `What can I make? ${line}`, intent: job.intent };
  }
  return { prompt: line, intent: job.intent };
}
