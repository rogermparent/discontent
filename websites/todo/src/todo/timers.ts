import {
  createHomeTimers,
  type HomeTimers,
} from "@discontent/timers/server/answer";
import { DueClock } from "@discontent/todo-collection/server/dueClock";
import { settingsFolder, stillSignedIn } from "../auth";
import { listsFolder } from "./place";

/* The server's start and its routes are built apart, and share only this. */
const shared = globalThis as { __todoTimers?: HomeTimers };

/** The timers of everyone who uses this app: one home, one washer. */
export const homeTimers = (): HomeTimers =>
  (shared.__todoTimers ??= createHomeTimers({
    folder: settingsFolder("timers"),
    signedIn: stillSignedIn,
  }));

/** Tells the same phones when a todo is due. Started once, with the server. */
export const dueClock = () =>
  new DueClock({
    folder: settingsFolder("timers"),
    phones: homeTimers().phones,
    lists: listsFolder(),
  });
