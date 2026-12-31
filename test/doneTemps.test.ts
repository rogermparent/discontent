import { describe, expect, it } from "vitest";
import {
  doneWhen,
  readRawPiece,
  USDA_TEMPS,
} from "recipe-website-common/util/doneTemps";
import { doneWords } from "recipe-website-common/util/doneWords";
import type { InstructionEntry } from "recipe-website-common/controller/types";

/*
 * The USDA's number on the step that cooks the meat. Every rule has a
 * real-shaped recipe that must say it and near misses that must say nothing.
 */

const read = (lines: string[], steps: (string | InstructionEntry)[]) =>
  doneWhen(
    lines.map((ingredient) => ({ ingredient })),
    steps.map((step) => (typeof step === "string" ? { text: step } : step)),
  );
/** Each note, as "step number: words". */
const notes = (lines: string[], steps: (string | InstructionEntry)[]) =>
  read(lines, steps)
    .flat()
    .flatMap((list, i) => list.map((done) => `${i + 1}: ${doneWords(done)}`));

describe("the table", () => {
  /* The chart: page 22 of the USDA's at-risk booklet, revised March 2025. */
  it("is the USDA's chart", () => {
    expect(USDA_TEMPS).toEqual({
      poultry: { f: 165, c: 74 },
      ground: { f: 160, c: 71 },
      cut: { f: 145, c: 63, rest: 3 },
      fish: { f: 145, c: 63 },
    });
  });

  it("never calls a food safe", () => {
    for (const kind of ["poultry", "ground", "cut", "fish"] as const) {
      for (const page of [undefined, { text: "130°F", lower: true }]) {
        const words = doneWords({
          food: "it",
          kind,
          temp: USDA_TEMPS[kind],
          page,
        });
        expect(words).toContain("USDA says");
        expect(words).not.toMatch(/safe/i);
      }
    }
  });
});

describe("readRawPiece", () => {
  it.each([
    ["6 boneless, skinless chicken thighs", "poultry", "chicken thighs"],
    ["1 (12 lb) whole turkey, thawed", "poultry", "whole turkey"],
    ["1 lb ground turkey", "poultry", "ground turkey"],
    ["1 1/2 pounds ground beef (80/20)", "ground", "ground beef"],
    ["500 g lamb mince", "ground", "lamb mince"],
    ["4 bone-in pork chops", "cut", "pork chops"],
    ["1 1/2 lb flank steak", "cut", "flank steak"],
    ["1 rack of lamb", "cut", "lamb"],
    ["1 (3 lb) beef tenderloin roast, trimmed", "cut", "beef tenderloin roast"],
    ["4 (6-ounce) salmon fillets", "fish", "salmon fillets"],
    ['<Multiplyable baseNumber="2" /> cod fillets', "fish", "cod fillets"],
    /* Ground, burgers and patties, wherever the line says it. */
    ["4 beef patties", "ground", "beef patties"],
    ["4 beef burger patties", "ground", "beef burger patties"],
    ["1 lb lamb burgers", "ground", "lamb burgers"],
    ["4 frozen beef hamburgers", "ground", "beef hamburgers"],
    ["1 lb pork, ground", "ground", "ground pork"],
    ["1 lb beef (ground)", "ground", "ground beef"],
    ["1 pound lamb, minced", "ground", "ground lamb"],
    ["1 lb ground lean pork", "ground", "ground pork"],
    ["1 lb ground wagyu beef", "ground", "ground beef"],
    ["1 lb pork shoulder, coarsely ground", "ground", "ground pork shoulder"],
    ["1 lb pork, ground with garlic", "ground", "ground pork"],
    ["1 lb beef meatballs", "ground", "beef meatballs"],
    ["2 hamburger steaks", "ground", "hamburger steaks"],
    ["1 lb lamb, ground, for kebabs", "ground", "ground lamb"],
    ["1 lb chicken, ground", "poultry", "ground chicken"],
    ["4 turkey burgers", "poultry", "turkey burgers"],
    /* The pepper is ground, the meat isn't. */
    ["4 pork chops, with freshly ground black pepper", "cut", "pork chops"],
    ["2 pork chops, ground white and black pepper", "cut", "pork chops"],
    ["2 lb lamb shoulder, rubbed with ground cumin", "cut", "lamb shoulder"],
    ["1 flank steak, 2 cloves minced garlic", "cut", "flank steak"],
    /* Either will do: the one the USDA wants hotter. */
    ["2 lb pork chops or chicken thighs", "poultry", "chicken thighs"],
  ])("reads %j", (line, kind, food) => {
    expect(readRawPiece(line)).toEqual({ kind, food });
  });

  it.each([
    "6 cups beef stock",
    "1 tablespoon chicken bouillon",
    "2 cups cooked chicken",
    "3 cups chicken, shredded",
    "1 lb chicken breast, cooked and cubed",
    "1 rotisserie chicken",
    "1 lb smoked salmon",
    "2 cans tuna in water",
    "2 tbsp fish sauce",
    "1 lb beef stew meat",
    "1 lb chicken breast, cut into thin strips",
    "1 lb flank steak, thinly sliced",
    "8 oz diced pork",
    "1 ham steak",
    "2 cauliflower steaks",
    "1 lb Italian sausage",
    "4 duck eggs",
    "1 lb pork chorizo",
    "1 lb beef kebabs",
    "1 lb beef chuck, finely chopped",
    "1 lb shrimp, peeled",
    "1 lb venison loin",
    "For the chicken:",
    "4 plant-based burger patties",
    "1 bag frozen steak fries",
    "1 lb fish sticks",
    "2 cups lamb's lettuce",
    "20 pork dumplings",
  ])("reads nothing in %j", (line) => {
    expect(readRawPiece(line)).toBeUndefined();
  });
});

describe("doneWhen", () => {
  it("marks the step that cooks it, not the ones that handle it", () => {
    expect(
      notes(
        ["6 chicken thighs", "1 lemon", "2 tbsp olive oil"],
        [
          "Preheat the oven to 425°F.",
          "Pat the chicken dry and rub with the oil.",
          "Roast for 35 to 40 minutes, until golden.",
          "Squeeze the lemon over the chicken and serve.",
        ],
      ),
    ).toEqual(["3: USDA says 165°F inside for chicken thighs."]);
  });

  it.each([
    [
      ["4 beef patties"],
      ["Grill the patties 4 minutes per side."],
      "beef patties",
    ],
    [
      ["1 lb pork, ground", "1 egg"],
      ["Mix and roll into meatballs.", "Bake for 20 minutes."],
      "ground pork",
    ],
    /* Bought whole, ground in a step. */
    [
      ["2 lb beef chuck"],
      ["Grind the beef.", "Form into patties.", "Grill for 8 minutes."],
      "ground beef chuck",
    ],
    [
      ["2 lb lamb shoulder"],
      [
        "Pulse the lamb in a food processor until coarse.",
        "Shape into koftas and grill for 8 minutes.",
      ],
      "ground lamb shoulder",
    ],
    [
      ["2 lb pork shoulder"],
      ["Shape the meat into burgers.", "Fry the burgers for 8 minutes."],
      "ground pork shoulder",
    ],
  ])("gives %j 160°F, and no rest", (lines, steps, food) => {
    const said = notes(lines, steps);
    expect(said).toHaveLength(1);
    expect(said[0]).toContain(`USDA says 160°F inside for ${food}.`);
  });

  it("keeps 145°F for a steak when only the pepper is ground", () => {
    expect(
      notes(
        ["2 ribeye steaks"],
        ["Grind the pepper over the steaks.", "Grill for 8 minutes."],
      ),
    ).toEqual([
      "2: USDA says 145°F inside for ribeye steaks, then 3 minutes’ rest.",
    ]);
  });

  it("keeps 145°F for a cut rolled up round something ground", () => {
    expect(
      notes(
        ["1 beef tenderloin", "8 oz mushrooms"],
        [
          "Pulse the mushrooms.",
          "Spread them over the beef and roll into a loaf.",
          "Bake the beef for 40 minutes.",
        ],
      ),
    ).toEqual([
      "3: USDA says 145°F inside for beef tenderloin, then 3 minutes’ rest.",
    ]);
  });

  it("says a burger recipe's own 145°F is under the USDA's", () => {
    expect(
      notes(
        ["4 lamb burgers"],
        ["Grill the burgers until the center reads 145°F."],
      ),
    ).toEqual([
      "1: This recipe says 145°F for the lamb burgers. USDA says 160°F inside.",
    ]);
  });

  it("gives a whole cut its rest", () => {
    expect(
      notes(
        ["4 pork chops"],
        ["Season the chops.", "Grill the pork chops 4 minutes per side."],
      ),
    ).toEqual([
      "2: USDA says 145°F inside for pork chops, then 3 minutes’ rest.",
    ]);
  });

  it("goes on the last step that cooks it: seared, then simmered", () => {
    expect(
      notes(
        ["4 chicken breasts", "1 cup cream", "1 onion"],
        [
          "Sear the chicken 4 minutes a side and set it on a plate.",
          "Cook the onion for 5 minutes. Pour in the cream and simmer the sauce for 3 minutes.",
          "Return the chicken to the pan, cover and cook for 10 minutes, until cooked through.",
          "Cook the rice for 15 minutes.",
        ],
      ),
    ).toEqual(["3: USDA says 165°F inside for chicken breasts."]);
  });

  it("counts through a group's steps", () => {
    const found = read(
      ["2 salmon fillets"],
      [
        { text: "Whisk the glaze." },
        {
          name: "For the salmon",
          instructions: [
            { text: "Brush with the glaze." },
            { text: "Bake for 12 minutes, until it flakes easily." },
          ],
        },
      ],
    );
    expect(found.map((entry) => entry.map((step) => step.length))).toEqual([
      [0],
      [0, 1],
    ]);
  });

  it("keeps the recipe's own number, and says whose is whose when it is lower", () => {
    const [[[steak]]] = read(
      ["2 ribeye steaks"],
      [
        "Sear until the internal temperature reaches 130°F for medium-rare or 145°F for medium.",
      ],
    );
    expect(steak.page).toEqual({ text: "130°F", lower: true });
    expect(doneWords(steak)).toBe(
      "This recipe says 130°F for the ribeye steaks. USDA says 145°F inside, then 3 minutes’ rest.",
    );
  });

  it("answers in the recipe's own Celsius", () => {
    expect(
      notes(
        ["1 whole chicken"],
        [
          "Roast the chicken at 200°C until a thermometer in the thickest part reads 70°C.",
        ],
      ),
    ).toEqual([
      "1: This recipe says 70°C for the whole chicken. USDA says 74°C inside.",
    ]);
  });

  it.each([
    ["the same number", "Roast the turkey until the thigh registers 165°F."],
    ["both units", "Roast until the thickest part reads 165°F (74°C)."],
    ["no degree sign", "Roast to an internal temperature of 165 F."],
    [
      "a number it climbs to",
      "Pull the turkey at an internal temperature of 160°F; it will rise to 165°F as it rests.",
    ],
  ])("adds nothing where the step says %s", (_, step) => {
    expect(notes(["1 (12 lb) turkey"], ["Dry the turkey.", step])).toEqual([]);
  });

  it("still gives the rest when a 145°F cut has none", () => {
    const cook = "Roast until the center of the pork reads 145°F.";
    expect(notes(["1 pork tenderloin"], [cook, "Slice and serve."])).toEqual([
      "1: USDA says 145°F inside for pork tenderloin, then 3 minutes’ rest.",
    ]);
    expect(notes(["1 pork tenderloin"], [cook, "Rest 10 minutes."])).toEqual(
      [],
    );
  });

  it("reads the oven's heat and the oil's as theirs", () => {
    expect(
      notes(
        ["8 chicken drumsticks"],
        [
          "Heat the oil to 175 degrees C on a thermometer.",
          "Fry the drumsticks for 12 minutes, keeping the oil at 160°C.",
        ],
      ),
    ).toEqual(["2: USDA says 165°F inside for chicken drumsticks."]);
  });

  it("tells two meats apart, each on its own step", () => {
    expect(
      notes(
        ["4 chicken thighs", "1 lb cod fillets", "1 cup rice"],
        [
          "Brown the chicken for 10 minutes, until cooked through. Set aside.",
          "Simmer the rice for 15 minutes.",
          "Lay the cod on top, cover and steam for 6 minutes.",
        ],
      ),
    ).toEqual([
      "1: USDA says 165°F inside for chicken thighs.",
      "3: USDA says 145°F inside for cod fillets.",
    ]);
  });

  it("makes one note of two meats in one meatball", () => {
    expect(
      notes(
        ["1 lb ground pork", "1 lb ground beef"],
        ["Roll the meat into meatballs.", "Bake the meatballs 20 minutes."],
      ),
    ).toEqual(["2: USDA says 160°F inside for ground pork and ground beef."]);
  });

  it("reads a number it climbs to in the step after", () => {
    expect(
      notes(
        ["2 pork tenderloins"],
        [
          "Roast the pork until a thermometer in the center reads 140°F.",
          "Rest 10 minutes; the temperature will rise to 145°F.",
        ],
      ),
    ).toEqual([]);
  });

  it("reads the bird's number beside the oven's", () => {
    expect(
      notes(
        ["1 (14 lb) turkey"],
        [
          "Reduce the oven to 325°F and roast the turkey until the breast registers 157°F, 2 to 3 hours.",
        ],
      ),
    ).toEqual([
      "1: This recipe says 157°F for the turkey. USDA says 165°F inside.",
    ]);
  });

  it("reads mince only when it is shaped", () => {
    const beef = ["1 lb ground beef", "4 buns"];
    expect(
      notes(beef, [
        "Shape into 4 patties.",
        "Grill the burgers 4 minutes per side.",
        "Toast the buns for 1 minute.",
      ]),
    ).toEqual(["2: USDA says 160°F inside for ground beef."]);
    expect(
      notes(beef, ["Cook the beef for 8 minutes, breaking it up."]),
    ).toEqual([]);
  });

  it.each<[string, string[], string[]]>([
    [
      "a cut cooked until it falls apart",
      ["4 pounds pork shoulder, cut into several large pieces"],
      [
        "Cover and cook for 3 hours, until the pork is tender.",
        "Shred the meat with two forks.",
      ],
    ],
    [
      "a long braise",
      ["1 beef chuck roast"],
      ["Add the beef, cover and simmer for 2 1/2 hours."],
    ],
    [
      "sous vide",
      ["2 strip steaks"],
      ["Cook the steaks sous vide at 130°F for 2 hours.", "Sear 1 minute."],
    ],
    [
      "meat cut small in the steps",
      ["2 chicken breasts"],
      ["Cut the chicken into 1-inch pieces.", "Fry the chicken 6 minutes."],
    ],
    [
      "how to keep or reheat it",
      ["2 chicken breasts"],
      ["Mix the chicken with salt.", "Reheat leftovers until 165°F inside."],
    ],
    ["no step that cooks it", ["2 salmon fillets"], ["Cure the salmon."]],
    ["no meat at all", ["2 cups rice"], ["Simmer for 15 minutes."]],
  ])("says nothing for %s", (_, lines, steps) => {
    expect(notes(lines, steps)).toEqual([]);
  });

  it("answers for a recipe with nothing in it", () => {
    expect(doneWhen()).toEqual([]);
  });
});
