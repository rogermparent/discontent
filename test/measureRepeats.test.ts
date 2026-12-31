import { describe, expect, test } from "vitest";
import {
  runAgain,
  type RepeatLine,
} from "../websites/recipe-website/editor/scripts/measureRepeats";

const pass: RepeatLine = { matched: true };
const miss: RepeatLine = { matched: false };

/** The runs an ask gets when its tries would go as `tries` says. */
function runs(
  tries: RepeatLine[],
  options: { repeat: number; missesOnly: boolean },
): RepeatLine[] {
  const done: RepeatLine[] = [];
  while (runAgain(done, options)) done.push(tries[done.length]);
  return done;
}

describe("runAgain", () => {
  test("without --repeat-misses every ask runs `repeat` times", () => {
    const options = { repeat: 3, missesOnly: false };
    expect(runs([pass, pass, pass], options)).toHaveLength(3);
    expect(runs([miss, pass, miss], options)).toHaveLength(3);
    expect(runs([pass], { repeat: 1, missesOnly: false })).toHaveLength(1);
  });

  test("with it a first pass is the only run", () => {
    const options = { repeat: 3, missesOnly: true };
    expect(runs([pass, miss, miss], options)).toEqual([pass]);
  });

  test("a miss gets every run, a pass after it included", () => {
    const options = { repeat: 3, missesOnly: true };
    expect(runs([miss, pass, pass], options)).toEqual([miss, pass, pass]);
    expect(runs([miss, pass, miss], options)).toEqual([miss, pass, miss]);
    expect(runs([miss, miss, miss], options)).toHaveLength(3);
  });

  test("a run that crashed is a miss, and an ask that can't run here is asked once", () => {
    const options = { repeat: 3, missesOnly: true };
    expect(runs([{}, pass, pass], options)).toHaveLength(3);
    expect(runs([{ skipped: "no search" }], options)).toHaveLength(1);
  });

  test("a try that is not scored for want of something saved decides nothing", () => {
    const unsaved: RepeatLine = {
      matched: false,
      skipped: "not saved",
      unsaved: true,
    };
    const options = { repeat: 3, missesOnly: true };
    expect(runs([unsaved, pass, miss], options)).toEqual([unsaved, pass]);
    expect(runs([unsaved, miss, pass], options)).toEqual([unsaved, miss, pass]);
    expect(runs([unsaved, unsaved, unsaved], options)).toHaveLength(3);
    expect(runs([miss, unsaved, pass], options)).toHaveLength(3);
  });
});
