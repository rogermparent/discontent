// @vitest-environment node
//
// `@discontent/cms/compare`: any number of records lined up, and what a model
// says about them checked. On bicycles, not recipes: the engine knows no kind.

import { describe, expect, it } from "vitest";

import {
  compareSheet,
  mostUsual,
  nearlyTheSame,
  oddOneOut,
  setsApart,
  type Sheet,
} from "@discontent/cms/compare/sheet";
import {
  checkEach,
  checkOverall,
  explainParts,
  numbersIn,
  type ExplainRecord,
} from "@discontent/cms/compare/explain";

const kg = (value: number | null) =>
  value === null
    ? null
    : { text: `${value} kg`, value, share: value / 10, lines: ["a1"] };
const words = (text: string | null) =>
  text === null ? null : { text, lines: ["a2"] };

const BIKES: Sheet = {
  records: ["Town", "Road", "Trail", "Cargo"].map((name) => ({
    id: name.toLowerCase(),
    name,
  })),
  fields: [
    {
      key: "frame",
      label: "Frame",
      group: "Parts",
      kind: "amount",
      empty: "none",
      cells: [kg(3), kg(2.9), kg(3.1), kg(9)],
    },
    {
      key: "basket",
      label: "Basket",
      group: "Parts",
      kind: "amount",
      empty: "none",
      cells: [null, null, null, kg(1)],
    },
    {
      key: "bell",
      label: "Bell",
      group: "Parts",
      kind: "has",
      empty: "none",
      cells: [words("bell"), words("bell"), null, words("bell")],
    },
    {
      key: "wheel",
      label: "Wheel",
      group: "Size",
      kind: "measure",
      near: 2,
      empty: "unsaid",
      say: ({ by }) => `${Math.abs(by)} in ${by > 0 ? "bigger" : "smaller"}`,
      cells: [28, 28, 29, 20].map((value) => ({
        text: `${value} in`,
        value,
        lines: ["a3"],
      })),
    },
    {
      key: "bars",
      label: "Bars",
      group: "Size",
      kind: "words",
      empty: "unsaid",
      cells: [words("flat"), words("drop"), words("flat"), null],
    },
    {
      key: "color",
      label: "Color",
      group: "Size",
      kind: "note",
      empty: "unsaid",
      cells: [words("red"), words("blue"), null, null],
    },
  ],
};

const marksOf = (key: string, sheet = BIKES) =>
  compareSheet(sheet)
    .find((field) => field.key === key)!
    .marks.map((mark) => mark && [mark.kind, mark.words]);

describe("a sheet compared", () => {
  it("says what is usual and who differs, each kind of field its own way", () => {
    const fields = compareSheet(BIKES);
    expect(fields.map(({ key, usual }) => [key, usual?.text])).toEqual([
      ["frame", "3 kg"],
      ["basket", undefined],
      ["bell", undefined],
      ["wheel", "28 in"],
      ["bars", "flat"],
      ["color", undefined],
    ]);
    expect(marksOf("frame")).toEqual([
      null,
      null,
      null,
      ["more", "3× as much"],
    ]);
    expect(marksOf("basket")[3]).toEqual(["only", "the only one with it"]);
    expect(marksOf("bell")).toEqual([
      null,
      null,
      ["without", "the only one without it"],
      null,
    ]);
    /* An inch is near enough; eight aren't. */
    expect(marksOf("wheel")).toEqual([
      null,
      null,
      null,
      ["less", "8 in smaller"],
    ]);
    expect(marksOf("bars")).toEqual([null, ["other", "drop"], null, null]);
    expect(marksOf("color")).toEqual([null, null, null, null]);
  });

  it("finds the odd one out, and the one most like the rest", () => {
    const fields = compareSheet(BIKES);
    expect(oddOneOut(fields, 4)).toBe(3);
    expect(mostUsual(fields, 4)).toBe(0);
    expect(setsApart(fields, 3).map(({ field }) => field.key)).toEqual([
      "frame",
      "basket",
      "wheel",
    ]);
    expect(setsApart(fields, 0)).toEqual([]);
  });

  it("has no odd one out of two, nor where none is far from the rest", () => {
    const two: Sheet = {
      records: BIKES.records.slice(0, 2),
      fields: BIKES.fields.map((field) => ({
        ...field,
        cells: field.cells.slice(0, 2),
      })),
    };
    expect(oddOneOut(compareSheet(two), 2)).toBeUndefined();
    const three: Sheet = {
      records: BIKES.records.slice(0, 3),
      fields: BIKES.fields.map((field) => ({
        ...field,
        cells: field.cells.slice(0, 3),
      })),
    };
    expect(oddOneOut(compareSheet(three), 3)).toBeUndefined();
  });

  it("says a missing amount is missing, and guesses none", () => {
    const sheet: Sheet = {
      records: BIKES.records,
      fields: [
        {
          ...BIKES.fields[0],
          cells: [
            kg(3),
            kg(3),
            kg(3),
            { text: "some frame", unsaid: true, lines: ["a1"] },
          ],
        },
      ],
    };
    const [field] = compareSheet(sheet);
    expect(field.marks[3]).toMatchObject({
      kind: "unsaid",
      words: "no amount given",
    });
    expect(field.usual?.value).toBe(3);
  });

  it("points out two that are nearly the same", () => {
    const part = (key: string, shares: number[]) => ({
      ...BIKES.fields[0],
      key,
      cells: shares.map((share) => ({
        text: `${share}`,
        value: share,
        share,
        lines: [],
      })),
    });
    const fields = compareSheet({
      records: BIKES.records.slice(0, 3),
      fields: [
        part("a", [0.5, 0.51, 0.2]),
        part("b", [0.3, 0.29, 0.3]),
        part("c", [0.2, 0.2, 0.5]),
      ],
    });
    expect(nearlyTheSame(fields, 3)).toEqual([[0, 1]]);
  });
});

const RECORDS: ExplainRecord[] = [
  {
    id: "R1",
    name: "Town",
    differences: [
      { text: "the only one with a basket", of: "basket", only: true },
      { text: "25% more steel", of: "steel" },
    ],
    lines: [
      { id: "a1", text: "3 kg frame" },
      { id: "a2", text: "basket for 5 kg" },
    ],
  },
  {
    id: "R2",
    name: "Road",
    differences: [],
    lines: [{ id: "a1", text: "2.9 kg frame" }],
  },
];

const each = (text: string, lines: string[], record = "R1") => ({
  records: [{ record, claims: [{ text, lines }] }],
});

describe("what a model says, checked", () => {
  const kept = (data: unknown) => {
    const { claims, dropped } = checkEach(data, RECORDS);
    return { texts: claims.get("R1")?.map(({ text }) => text) ?? [], dropped };
  };

  it("keeps a sentence with lines of its own", () => {
    const { claims } = checkEach(
      each("The basket holds 5 kg [a2].", ["a2", "R1.a1"]),
      RECORDS,
    );
    expect(claims.get("R1")).toEqual([
      {
        text: "The basket holds 5 kg.",
        lines: [
          { record: "R1", line: "a2" },
          { record: "R1", line: "a1" },
        ],
      },
    ]);
  });

  it("drops one with no line, or only another's", () => {
    expect(kept(each("It rides well.", [])).texts).toEqual([]);
    expect(kept(each("It rides well.", ["a9"])).texts).toEqual([]);
    expect(kept(each("It rides well.", ["R2.a1"])).texts).toEqual([]);
  });

  it("drops a number nobody wrote or worked out", () => {
    expect(kept(each("It is 40% heavier.", ["a1"])).dropped[0]).toContain(
      "a number that is in none of its lines (40)",
    );
    expect(kept(each("It has 25% more steel.", ["a1"])).texts).toHaveLength(1);
  });

  it('drops a "twice" or an "only one" that the code didn\'t find', () => {
    expect(kept(each("It has twice the steel.", ["a1"])).texts).toEqual([]);
    expect(
      kept(each("It is the only one with a frame.", ["a1"])).texts,
    ).toEqual([]);
    expect(
      kept(each("It is the only one with a basket.", ["a2"])).texts,
    ).toHaveLength(1);
  });

  it("reads numbers as they are written", () => {
    expect(numbersIn("1 1/2 cups, 1½, ¾, 1,200 g and 0.5")).toEqual([
      1.5, 1.5, 0.75, 1200, 0.5,
    ]);
  });

  it("keeps ways only where they split the set, each on its own lines", () => {
    const answer = {
      shared: [
        { text: "All 2 have a frame.", lines: ["R1.a1", "R2.a1"] },
        { text: "Both are blue.", lines: [] },
      ],
      ways: [
        {
          name: "Carriers",
          records: ["R1"],
          text: "It carries things.",
          lines: ["R1.a2"],
        },
        {
          name: "Racers",
          records: ["R2", "R1"],
          text: "It is light.",
          lines: ["R2.a1"],
        },
      ],
    };
    const { overall, dropped } = checkOverall(answer, RECORDS);
    expect(overall.shared.map(({ text }) => text)).toEqual([
      "All 2 have a frame.",
    ]);
    expect(overall.ways.map(({ name, records }) => [name, records])).toEqual([
      ["Carriers", ["R1"]],
      ["Racers", ["R2"]],
    ]);
    expect(dropped).toHaveLength(1);
    /* One way is no split. */
    expect(
      checkOverall({ ways: [answer.ways[0]] }, RECORDS).overall.ways,
    ).toEqual([]);
  });

  it("asks about a big set in parts that fit", () => {
    const many = Array.from({ length: 9 }, (_, at) => ({
      ...RECORDS[1],
      id: `R${at + 1}`,
    }));
    const size = () => 100;
    expect(
      explainParts(many, { size, room: 1_000, most: 4 }).map((p) => p.length),
    ).toEqual([4, 4, 1]);
    expect(
      explainParts(many, { size, room: 250, most: 4 }).map((p) => p.length),
    ).toEqual([2, 2, 2, 2, 1]);
    /* One too big for the room is still asked about, alone. */
    expect(
      explainParts(many.slice(0, 2), { size, room: 10, most: 4 }),
    ).toHaveLength(2);
  });
});
