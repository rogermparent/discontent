/**
 * 69n: the kinds of push notification, each a switch per device in
 * Settings › Notifications. Dependency-free: the settings page's client
 * component reads the labels.
 */

export const PUSH_KINDS = ["timers", "imports", "curator"] as const;

export type PushKind = (typeof PUSH_KINDS)[number];

export type PushKinds = Record<PushKind, boolean>;

/** A device that turns notifications on gets every kind. */
export const DEFAULT_PUSH_KINDS: PushKinds = {
  timers: true,
  imports: true,
  curator: true,
};

export const PUSH_KIND_LABELS: Record<
  PushKind,
  { label: string; hint: string }
> = {
  timers: {
    label: "Timers",
    hint: "A kitchen timer you start on this device rings here when it's done, even with the app in the background, until you stop it. While it counts, a quiet note says when it will ring. A meal plan with an Eat at time says when to start each dish.",
  },
  imports: {
    label: "Imports",
    hint: "When an import finishes or fails, one started in a terminal too.",
  },
  curator: {
    label: "Curator",
    hint: "When a curator run leaves changes waiting on you.",
  },
};

export function isPushKind(value: unknown): value is PushKind {
  return (PUSH_KINDS as readonly unknown[]).includes(value);
}

/** `kinds` as a request sends them: only the three, only booleans. */
export function parseKinds(value: unknown): Partial<PushKinds> | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return undefined;
  }
  const out: Partial<PushKinds> = {};
  for (const [key, on] of Object.entries(value)) {
    if (isPushKind(key) && typeof on === "boolean") out[key] = on;
  }
  return out;
}
