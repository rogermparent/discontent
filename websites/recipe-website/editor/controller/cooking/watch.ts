/**
 * "The cooking changed", for the screens that listen (`/api/cooking/events`):
 * a version, which moves with each change this editor writes. Only this process
 * writes them, so there is nothing to look for on the disk.
 */
type Listener = (version: string) => void;

interface CookingWatch {
  /** This process: a restart reads as a change. */
  readonly boot: string;
  readonly changes: Map<string, number>;
  readonly listeners: Map<string, Set<Listener>>;
}

/* One a process: Next bundles the two routes apart. */
const STATE = Symbol.for("recipe-editor/cookingWatch");

function cookingWatch(): CookingWatch {
  const holder = globalThis as { [STATE]?: CookingWatch };
  return (holder[STATE] ??= {
    boot: Date.now().toString(36),
    changes: new Map(),
    listeners: new Map(),
  });
}

export function cookingVersion(user: string): string {
  const { boot, changes } = cookingWatch();
  return `${boot}.${changes.get(user) ?? 0}`;
}

export function noteCooking(user: string): void {
  const { changes, listeners } = cookingWatch();
  changes.set(user, (changes.get(user) ?? 0) + 1);
  const version = cookingVersion(user);
  for (const listener of [...(listeners.get(user) ?? [])]) listener(version);
}

/** Hear the version now, and at each change. Answers how to stop. */
export function watchCooking(user: string, listener: Listener): () => void {
  const { listeners } = cookingWatch();
  const own = listeners.get(user) ?? new Set();
  listeners.set(user, own.add(listener));
  listener(cookingVersion(user));
  return () => {
    own.delete(listener);
    if (own.size === 0 && listeners.get(user) === own) listeners.delete(user);
  };
}
