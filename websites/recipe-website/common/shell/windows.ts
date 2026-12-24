/**
 * The app's other windows and their tabs (70e, D4a), framework-free: each
 * window says what it has open on a BroadcastChannel, and the tab list shows
 * them. A page can't bring another window forward, so a tab there can only
 * be opened here too.
 */

import { newId } from "./instance";

/** A tab as another window names it. */
export type OtherTab = { id: string; url: string; title: string };
export type OtherWindow = {
  id: string;
  /** Whose it is: a hash, null for a guest. */
  owner: string | null;
  active: string;
  pages: OtherTab[];
};

type Message =
  | { type: "tabs"; window: OtherWindow }
  | { type: "ask" }
  | { type: "gone"; id: string };

/** How long a window has to answer before it is taken to be gone. */
const ANSWER_MS = 1_000;

export type Windows = {
  /** This window's tabs changed. */
  say(): void;
  /** The list is being looked at: who is still there? */
  ask(): void;
  list(owner: string | null): OtherWindow[];
  stop(): void;
};

export function shareTabs(
  win: Window & typeof globalThis,
  name: string,
  own: () => Omit<OtherWindow, "id"> | null,
  onChange: () => void,
): Windows {
  const id = newId();
  const channel = new win.BroadcastChannel(`${name}:tabs`);
  const others = new Map<string, OtherWindow>();
  let silent = new Set<string>();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let last = "";

  const post = (message: Message) => channel.postMessage(message);
  const say = (again = false) => {
    const mine = own();
    if (!mine) return;
    const text = JSON.stringify(mine);
    if (text === last && !again) return;
    last = text;
    post({ type: "tabs", window: { ...mine, id } });
  };
  channel.addEventListener("message", (event: MessageEvent<Message>) => {
    const message = event.data;
    if (message?.type === "ask") say(true);
    else if (message?.type === "tabs") {
      others.set(message.window.id, message.window);
      silent.delete(message.window.id);
      onChange();
    } else if (message?.type === "gone" && others.delete(message.id)) {
      onChange();
    }
  });
  const gone = () => post({ type: "gone", id });
  const back = () => say(true);
  win.addEventListener("pagehide", gone);
  win.addEventListener("pageshow", back);

  const ask = () => {
    clearTimeout(timer);
    silent = new Set(others.keys());
    post({ type: "ask" });
    timer = setTimeout(() => {
      if (silent.size === 0) return;
      for (const one of silent) others.delete(one);
      onChange();
    }, ANSWER_MS);
  };
  ask();

  return {
    say: () => say(),
    ask,
    list: (owner) =>
      [...others.values()].filter((other) => other.owner === owner),
    stop() {
      clearTimeout(timer);
      gone();
      win.removeEventListener("pagehide", gone);
      win.removeEventListener("pageshow", back);
      channel.close();
    },
  };
}
