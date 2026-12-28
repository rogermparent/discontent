/**
 * Has phones told when a todo is due, on the push path the timers have
 * (`@discontent/timers`). It looks at the lists once a minute, so a deadline
 * that was changed anywhere, by anyone, is right.
 *
 * It keeps no list of what has rung, only up to when each phone was told: what
 * becomes due after that rings, once. After the app was down it catches up.
 */
import { createHash } from "node:crypto";
import path from "node:path";
import { freshenIndexes } from "@discontent/cms/content/freshenIndexes";
import {
  inTurn,
  readJson,
  writePrivateJson,
} from "@discontent/timers/server/files";
import type { Phones } from "@discontent/timers/server/phones";
import { z } from "zod";
import { todoTypes } from "../controller/config";
import { dueBetween, wallClock } from "../controller/due";
import { readNow } from "../controller/read";
import type { Now } from "../controller/types";

const LOOK_MS = 60_000;
/** Later than this it isn't news any more, for the app or a phone that is off. */
const LATE_MS = 12 * 60 * 60_000;
const KEEP_MS = 10 * 60_000;

const Told = z.record(z.string(), z.number());

export interface DueClockOptions {
  /** Private, for what is remembered. */
  folder: string;
  phones: Pick<Phones, "list" | "send">;
  /** The folder of the lists. */
  lists: string;
  read?: (lists: string) => Promise<Pick<Now, "todos" | "lists">>;
  now?: () => number;
}

async function readLists(folder: string) {
  /* As a page does it; busy, they are read as they were. */
  await freshenIndexes(todoTypes, folder).catch(() => {});
  return readNow(folder);
}

/** A phone's address is a secret, and isn't kept a second time. */
const nameOf = (endpoint: string) =>
  createHash("sha256").update(endpoint).digest("hex").slice(0, 16);

export class DueClock {
  private readonly file: string;
  private readonly now: () => number;
  private readonly turn = inTurn();
  /** Up to when each phone was told. */
  private told?: Record<string, number>;
  private keptAt = 0;
  private timeout?: ReturnType<typeof setTimeout>;
  private failing = false;

  constructor(private readonly options: DueClockOptions) {
    this.file = path.join(options.folder, "due.json");
    this.now = options.now ?? Date.now;
  }

  async start(): Promise<void> {
    await this.look()
      .then(() => (this.failing = false))
      .catch((error) => {
        if (!this.failing) console.warn("[due]", error);
        this.failing = true;
      });
    /* At the start of the next minute, which is when things are due. */
    this.timeout = setTimeout(
      () => void this.start(),
      LOOK_MS - (this.now() % LOOK_MS) + 50,
    );
    this.timeout.unref();
  }

  stop() {
    clearTimeout(this.timeout);
  }

  /** Tell every phone of what became due since it was last told. */
  look(): Promise<void> {
    return this.turn(async () => {
      const { phones, lists, read = readLists } = this.options;
      const before = (this.told ??=
        Told.safeParse(await readJson(this.file)).data ?? {});
      const now = this.now();
      const wanting = (await phones.list()).flatMap(
        ({ zone, due, ...phone }) =>
          zone && due ? [{ phone, zone, due }] : [],
      );
      if (wanting.length === 0) {
        this.told = {};
      } else {
        const all = await read(lists);
        let rang = false;
        const told = await Promise.all(
          wanting.map(async ({ phone, zone, due }) => {
            const name = nameOf(phone.endpoint);
            /* One that only just asked is told of what comes. */
            const last = Math.max(before[name] ?? now, now - LATE_MS);
            const news = dueBetween(
              all,
              wallClock(last, zone),
              wallClock(now, zone),
              due,
            );
            const sent = await Promise.all(
              news.map((due) =>
                phones.send(phone, { due }, `due:${due.id}`, LATE_MS / 1000),
              ),
            );
            rang ||= news.length > 0;
            /* None got through: no internet, say. Again in a minute. */
            const failed = news.length > 0 && !sent.includes(true);
            return [name, failed ? last : now] as const;
          }),
        );
        this.told = Object.fromEntries(told);
        if (rang) this.keptAt = 0;
      }
      if (
        now - this.keptAt >= KEEP_MS &&
        JSON.stringify(this.told) !== JSON.stringify(before)
      ) {
        await writePrivateJson(this.file, this.told);
        this.keptAt = now;
      }
    });
  }
}
