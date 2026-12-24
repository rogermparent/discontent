import { StrictMode, useState } from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import {
  PageKeeperContext,
  useKeptState,
  type Keeper,
} from "recipe-website-common/context/PageKeeper";
import {
  keptTimers,
  timerKey,
  timerOnPage,
} from "recipe-website-common/util/kitchenTimers";
import { readKeptWalk } from "recipe-website-common/components/ShoppingPage/Walkthrough";
import { freshChoices } from "../websites/recipe-website/editor/controller/agent/askComposer";
import { readKeptAsk } from "../websites/recipe-website/editor/src/curator/keptAsk";

/*
 * 70c: what a page keeps with the installed app's session, and how each
 * reader checks what an older or newer version may have written.
 */

afterEach(cleanup);

const memory = (start: Record<string, unknown> = {}) => {
  const held = { ...start };
  const keeper: Keeper = {
    read: (name) => held[name],
    write: (name, value) => void (held[name] = value),
  };
  return { held, keeper };
};

function Note() {
  const [text, setText] = useState("");
  useKeptState("note", text, (kept) => {
    if (typeof kept === "string") setText(kept);
  });
  return (
    <input
      data-testid="note"
      value={text}
      onChange={(event) => setText(event.target.value)}
    />
  );
}
const page = (keeper: Keeper | null) => (
  <StrictMode>
    <PageKeeperContext
      value={keeper && { page: keeper, window: memory().keeper }}
    >
      <Note />
    </PageKeeperContext>
  </StrictMode>
);
const note = () => screen.getByTestId<HTMLInputElement>("note");
const shown = () => note().value;
const set = (value: string) => fireEvent.change(note(), { target: { value } });

describe("useKeptState", () => {
  it("brings back what was kept, and never writes the start over it", () => {
    const { held, keeper } = memory({ note: "half a thought" });
    render(page(keeper));
    expect(shown()).toBe("half a thought");
    expect(held.note).toBe("half a thought");
  });

  it("waits for the shell, and lets what was typed meanwhile stand", () => {
    const { keeper } = memory({ note: "old" });
    const late = render(page(null));
    expect(shown()).toBe("");
    late.rerender(page(keeper));
    expect(shown()).toBe("old");
    cleanup();

    const typed = memory({ note: "old" });
    const early = render(page(null));
    set("new");
    early.rerender(page(typed.keeper));
    expect(shown()).toBe("new");
    expect(typed.held.note).toBe("new");
  });

  it("keeps each change, back to the start included", () => {
    const { held, keeper } = memory();
    render(page(keeper));
    expect(held).toEqual({});
    set("a");
    expect(held.note).toBe("a");
    set("");
    expect(held.note).toBe("");
  });
});

describe("the timers a closed app kept", () => {
  const HOUR = 60 * 60_000;
  const timer = {
    id: "/recipe/a#s",
    label: "Step 1",
    text: "1 min",
    seconds: 60,
  };

  it("are those still wanted: running, or ended or paused within 12 hours", () => {
    const now = 100 * HOUR;
    const long = { ...timer, status: "running", endsAt: now + 20 * HOUR };
    const due = { ...timer, status: "running", endsAt: now - HOUR };
    const paused = { ...timer, status: "paused", since: now - HOUR };
    expect(
      keptTimers(
        [
          long,
          due,
          paused,
          { ...due, endsAt: now - 13 * HOUR },
          { ...paused, since: now - 13 * HOUR },
          { ...timer, status: "burnt", since: now },
          { id: 4 },
          null,
        ],
        now,
      ),
    ).toEqual([long, due, paused]);
    expect(keptTimers("nonsense", now)).toEqual([]);
  });

  it("are told apart by their page, and known there by their step", () => {
    expect(timerKey("/recipe/a", "step-1-0")).not.toBe(
      timerKey("/recipe/b", "step-1-0"),
    );
    const id = timerKey("/recipe/a", "step-1-0");
    expect(timerOnPage({ id, page: "/recipe/a" })).toBe("step-1-0");
    expect(timerOnPage({ id: "step-1-0" })).toBe("step-1-0");
  });
});

describe("the curator's kept ask", () => {
  const choices = freshChoices("week", 4, 3);
  const ask = {
    draft: "dinners",
    choices,
    buildOpen: true,
    setAside: null,
    intent: "plan",
    newerWebTools: false,
  };

  it("reads back as it was, through JSON", () => {
    expect(readKeptAsk(JSON.parse(JSON.stringify(ask)))).toEqual(ask);
  });

  it("drops what another version wrote and this one can't read", () => {
    const { counts: _gone, ...old } = choices;
    const read = readKeptAsk({ ...ask, choices: old, intent: "dance" });
    expect(read?.draft).toBe("dinners");
    expect(read?.choices).toBeUndefined();
    expect(read?.intent).toBeUndefined();
    expect(readKeptAsk({ choices })).toBeNull();
  });
});

describe("the kept walkthrough", () => {
  it("keeps sound answers only", () => {
    const good = ["a", { status: "skipped", proposal: { id: "a", rows: [] } }];
    expect(
      readKeptWalk({
        answered: [good, ["b", { status: "eaten" }], "c", ["d", null]],
        cursor: "a",
        picked: 4,
      }),
    ).toEqual({
      answered: [good],
      cursor: "a",
      viewing: undefined,
      picked: undefined,
    });
    expect(readKeptWalk({})).toBeNull();
  });
});
