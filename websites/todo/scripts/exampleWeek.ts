/**
 * Two people's copies of the same lists, after a made-up week: some of it
 * online, and one evening when both were offline and changed things. Used by
 * `two-copies.ts` and by the browser tests.
 */
import { mkdir } from "node:fs/promises";
import path from "node:path";
import {
  ensureCopy,
  syncCopy,
  type TodoPlace,
} from "@discontent/todo-collection/controller/copy";
import type { Attaching } from "@discontent/todo-collection/controller/attached";
import { addDays, dayHere } from "@discontent/todo-collection/controller/dates";
import type { PlanChange } from "@discontent/todo-collection/controller/plan";
import * as todo from "@discontent/todo-collection/controller/write";
import { runGit } from "@discontent/cms/git/run";
import { ulid } from "@discontent/cms/util/ulid";

export interface TwoCopies {
  /** The repository between them, which nobody works in. */
  hub: string;
  maya: TodoPlace;
  leo: TodoPlace;
}

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

/** Where each copy of an example is, in its folder. */
export function examplePlaces(folder: string): TwoCopies {
  const place = (name: string): TodoPlace => ({
    contentDirectory: path.join(folder, name.toLowerCase()),
    author: { name, email: `${name.toLowerCase()}@todo.invalid` },
  });
  return {
    hub: path.join(folder, "hub.git"),
    maya: place("Maya"),
    leo: place("Leo"),
  };
}

async function connect({ hub, maya, leo }: TwoCopies) {
  await runGit(await ensureCopy(maya), ["remote", "add", "origin", hub]);
  await inStep(maya);
  await runGit(path.dirname(hub), [
    "clone",
    "--quiet",
    hub,
    leo.contentDirectory,
  ]);
  /* So what git does there by itself is Leo's and not the computer's. */
  await runGit(leo.contentDirectory, ["config", "user.name", leo.author.name]);
  await runGit(leo.contentDirectory, [
    "config",
    "user.email",
    leo.author.email,
  ]);
}

async function inStep(...places: TodoPlace[]) {
  for (const place of places) {
    const { state } = await syncCopy(place);
    if (state !== "synced") throw new Error(`The copies are ${state}.`);
  }
}

/** Set git's clock, so the week is a week and not one minute. */
function clock(end: number) {
  let at = 0;
  const set = () => {
    process.env.GIT_AUTHOR_DATE =
      process.env.GIT_COMMITTER_DATE = `${Math.floor(at / 1000)} +0000`;
  };
  return {
    /** So many days before the end, at that hour here. */
    to(days: number, hour: number, minute = 0) {
      const day = new Date(end - days * DAY);
      day.setHours(hour, minute, 0, 0);
      at = Math.max(at + MINUTE, day.getTime());
      set();
    },
    tick(minutes = 3) {
      at += minutes * MINUTE;
      set();
    },
  };
}

export async function makeExampleWeek(
  folder: string,
  end = Date.now(),
): Promise<TwoCopies> {
  const copies = examplePlaces(folder);
  const { hub, maya, leo } = copies;
  await mkdir(hub, { recursive: true });
  await runGit(hub, ["init", "--quiet", "--bare", "-b", "main"]);
  await mkdir(maya.contentDirectory, { recursive: true });
  const before = {
    author: process.env.GIT_AUTHOR_DATE,
    committer: process.env.GIT_COMMITTER_DATE,
  };
  const time = clock(end);
  const ids = new Map<string, string>();
  /* After the week, as seen from its end. */
  const day = (days: number) => addDays(dayHere(new Date(end)), days);
  const attached: Record<string, Attaching> = {
    "Buy firewood": { deadline: `${day(2)}T17:00`, tags: ["errand"] },
    "Return the library books": { deadline: day(-1), tags: ["errand"] },
    "Fix the dripping tap": {
      deadline: day(-1),
      tags: ["repairs"],
      priority: "A",
    },
    "Hang the hallway mirror": {
      scheduled: day(1),
      tags: ["repairs"],
      minutes: 30,
    },
  };
  const add = async (who: TodoPlace, list: string, ...titles: string[]) => {
    for (const title of titles) {
      ids.set(
        title,
        await todo.addTodo(who, list, title, undefined, attached[title]),
      );
      time.tick(1);
    }
  };
  const tick = async (who: TodoPlace, ...titles: string[]) => {
    for (const title of titles) {
      await todo.setDone(who, ids.get(title)!, true);
      time.tick();
    }
  };
  const both = () => inStep(maya, leo, maya);

  try {
    time.to(6, 19, 10);
    const cabin = await todo.createList(maya, "Cabin weekend");
    time.tick(1);
    await add(
      maya,
      cabin,
      "Book the cabin",
      "Ask the neighbors to feed the cat",
      "Check the tires",
      "Buy firewood",
      "Pack the board games",
      "Print the trail map",
    );
    await connect(copies);

    time.to(5, 8, 20);
    await tick(leo, "Book the cabin");
    await add(leo, cabin, "Find the good flashlight", "Download some music");
    await both();
    time.to(5, 18, 5);
    const house = await todo.createList(leo, "Around the house");
    time.tick(1);
    await add(
      leo,
      house,
      "Fix the dripping tap",
      "Return the library books",
      "Water the tomatoes",
      "Hang the hallway mirror",
    );
    for (const [title, minutes] of [
      ["Washer", 75],
      ["Dryer", 55],
    ] as const) {
      await todo.saveTemplate(leo, { title, list: house, minutes });
      time.tick(1);
    }
    await both();

    time.to(4, 12, 40);
    await todo.editTodo(maya, ids.get("Buy firewood")!, {
      title: "Buy firewood",
      note: "Two bundles. The farm stand has it.",
    });
    time.tick();
    await tick(maya, "Return the library books");
    const farm = await todo.createList(maya, "Farm stand");
    time.tick(1);
    await add(maya, farm, "Sweet corn", "Peaches", "Eggs");
    const hardware = await todo.createList(maya, "Hardware store");
    time.tick(1);
    await add(maya, hardware, "Tap washer", "Picture hooks", "Lamp oil");
    await both();

    time.to(3, 19, 30);
    await todo.moveTodo(leo, ids.get("Check the tires")!, "top");
    time.tick();
    await tick(leo, "Ask the neighbors to feed the cat");
    await add(leo, hardware, "Batteries, AA");
    await todo.createTogether(leo, "Saturday trip", [farm, hardware]);
    time.tick();
    await both();

    /* An evening apart: both are offline, and both carry on. */
    time.to(2, 20, 0);
    await add(maya, cabin, "Marshmallows");
    await tick(maya, "Pack the board games");
    await todo.editTodo(maya, ids.get("Buy firewood")!, {
      title: "Buy firewood and kindling",
      note: "Two bundles. The farm stand has it.",
    });
    time.to(2, 20, 5);
    await tick(leo, "Check the tires", "Find the good flashlight");
    await add(leo, cabin, "Rain jackets");
    await todo.deleteTodo(leo, ids.get("Download some music")!);
    time.tick();
    await todo.editTodo(leo, ids.get("Print the trail map")!, {
      title: "Print the trail map",
      note: "The long loop, not the lake one.",
    });
    time.to(1, 7, 45);
    await both();

    time.to(1, 12, 15);
    await todo.createTogether(maya, "Saturday catch up", [cabin, house]);
    time.tick();
    await tick(maya, "Print the trail map", "Water the tomatoes");
    await both();
    time.to(1, 18, 30);
    await tick(leo, "Tap washer", "Picture hooks", "Peaches");
    await both();

    /* A plan to try, which the list knows nothing of. */
    time.tick();
    const rain = await todo.startPlan(maya, `list/${cabin}`);
    await todo.renamePlan(maya, rain, "If it rains");
    for (const change of [
      { name: "moveTodo", args: [ids.get("Rain jackets")!, "top"] },
      {
        name: "editTodo",
        args: [
          ids.get("Buy firewood")!,
          { title: "Buy firewood for the stove", note: "Two bundles, dry." },
        ],
      },
      { name: "deleteTodo", args: [ids.get("Marshmallows")!] },
      {
        name: "addTodo",
        args: [cabin, "Bring a jigsaw", ulid().toLowerCase()],
      },
    ] satisfies PlanChange[]) {
      time.tick();
      await todo.changePlan(maya, rain, change);
    }
    await both();
  } finally {
    for (const [name, value] of [
      ["GIT_AUTHOR_DATE", before.author],
      ["GIT_COMMITTER_DATE", before.committer],
    ] as const) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  }
  return copies;
}
