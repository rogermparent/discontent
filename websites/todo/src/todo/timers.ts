import {
  createHomeTimers,
  type HomeTimers,
} from "@discontent/timers/server/answer";
import { settingsFolder, stillSignedIn } from "../auth";

/* The server's start and its routes are built apart, and share only this. */
const shared = globalThis as { __todoTimers?: HomeTimers };

/** The timers of everyone who uses this app: one home, one washer. */
export const homeTimers = (): HomeTimers =>
  (shared.__todoTimers ??= createHomeTimers({
    folder: settingsFolder("timers"),
    signedIn: stillSignedIn,
  }));
