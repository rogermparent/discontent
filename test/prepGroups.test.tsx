import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import RecipeFields from "recipe-website-common/components/Form";
import { RecipeFormShell } from "recipe-website-common/components/Form/RecipeFormShell";
import {
  moveToNext,
  withoutGroup,
} from "recipe-website-common/components/Form/Instructions/PrepEditor";
import { ChoicesProvider } from "recipe-website-common/components/View/Choices";
import { FocusViewButton } from "recipe-website-common/components/View/FocusView";
import { Ingredients } from "recipe-website-common/components/View/Ingredients";
import { Instructions } from "recipe-website-common/components/View/Instructions";
import { MultiplierProvider } from "recipe-website-common/components/View/Multiplier/Provider";
import { TimersProvider } from "recipe-website-common/components/View/Timers";
import { UnitProvider } from "recipe-website-common/components/View/Units";
import type {
  InstructionEntry,
  PrepGroup,
  Recipe,
} from "recipe-website-common/controller/types";
import { appState } from "recipe-website-common/state/appState";
import { byPrepGroup } from "recipe-website-common/state/kinds";
import {
  plainChoices,
  shownPath,
} from "recipe-website-common/util/alternatives";
import {
  cleanPrep,
  hasPrep,
  prepElsewhere,
  prepList,
  prepTick,
  prepTitle,
} from "recipe-website-common/util/prepGroups";
import { readVariations } from "recipe-website-common/util/readChoices";
import { fieldLines } from "recipe-website-common/util/editRequest";
import {
  resolveStepUses,
  stepPrep,
  stepUses,
} from "recipe-website-common/util/stepIngredients";
import {
  checkUsesAnswer,
  stableAnswers,
  usesChanges,
  usesOffers,
  usesOutline,
} from "recipe-website-common/util/usesSuggestions";
import { vesselsIn } from "recipe-website-common/util/vessels";
import parseRecipeFormData from "../websites/recipe-website/editor/controller/parseFormData";
import { patchInstructions } from "../websites/recipe-website/editor/controller/curation/fillRecipe";
import {
  RecipePatchSchema,
  toInstructions,
} from "../websites/recipe-website/editor/controller/curation/schema";
import {
  carryPrep,
  EditValuesSchema,
} from "../websites/recipe-website/editor/controller/llm/editCheck";

/* Prep groups (docs/prep-groups.md): a step's ingredients, named, listed up
 * front, and nothing at all for a recipe nobody grouped. */

vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(),
  usePathname: () => "/recipe/muffins",
}));
vi.mock("next/link", () => ({
  default: ({ href, children }: { href: string; children: unknown }) => (
    <a href={href}>{children as never}</a>
  ),
}));

const m = (n: string) => `<Multiplyable baseNumber="${n}" />`;

/** Muffins as an import leaves them: an amount split over two steps, a line
 * no step names, a heading. */
const INGREDIENTS = [
  { ingredient: `${m("2")} cups (${m("240")} g) all-purpose flour` },
  { ingredient: `${m("1")} teaspoon baking soda` },
  { ingredient: `${m("1/2")} teaspoon salt` },
  { ingredient: `${m("1/2")} cup sugar, divided` },
  { ingredient: `${m("2")} large eggs` },
  { ingredient: `${m("1/2")} cup buttermilk` },
  { ingredient: "To finish:", type: "heading" as const },
  { ingredient: `${m("1")} cup blueberries` },
  { ingredient: "Cooking spray" },
];
const TEXTS = [
  "In a large bowl, whisk the flour, baking soda, salt and half the sugar.",
  "In a jug, beat the eggs and buttermilk.",
  "Pour the jug into the bowl and fold in the blueberries.",
  "Scatter the rest of the sugar on top and bake for 20 minutes.",
];
const PLAIN: InstructionEntry[] = TEXTS.map((text) => ({ text }));
const DRY: PrepGroup = { name: "Dry mix", note: "large bowl" };

const grouped = (...prep: (PrepGroup[] | undefined)[]): InstructionEntry[] =>
  TEXTS.map((text, i) => ({ text, ...(prep[i] ? { prep: prep[i] } : {}) }));

function listOf(
  instructions: InstructionEntry[],
  ingredients: Recipe["ingredients"] = INGREDIENTS,
) {
  const uses = stepUses(ingredients, instructions);
  return prepList(
    ingredients!,
    { instructions, uses, groups: stepPrep(ingredients, instructions, uses) },
    shownPath(plainChoices(instructions, ingredients!.length)),
  );
}

describe("a step's groups", () => {
  it("are none on a recipe nobody grouped, and its steps read as they did", () => {
    const prep = stepPrep(INGREDIENTS, PLAIN);
    expect(prep).toEqual([[[]], [[]], [[]], [[]]]);
    expect(hasPrep(prep)).toBe(false);
    expect(stepUses(INGREDIENTS, PLAIN)).toEqual([
      [[0, 1, 2, 3]],
      [[4, 5]],
      [[7]],
      [[3]],
    ]);
  });

  it("follow the step: one group has whatever it uses, and stores no list", () => {
    const instructions = grouped([DRY]);
    expect(stepPrep(INGREDIENTS, instructions)[0][0]).toEqual([
      { ...DRY, lines: [0, 1, 2, 3] },
    ]);
    /* Naming it changes nothing about what any step uses. */
    expect(stepUses(INGREDIENTS, instructions)).toEqual(
      stepUses(INGREDIENTS, PLAIN),
    );
  });

  it("share the step's lines out, none twice, none lost", () => {
    const named = (prep: PrepGroup[]) =>
      stepPrep(INGREDIENTS, grouped(prep))[0][0].map(({ lines }) => lines);
    expect(
      named([DRY, { name: "Lift", uses: ["baking soda", "salt"] }]),
    ).toEqual([
      [0, 3],
      [1, 2],
    ]);
    /* All of them named: what is over is a group without a name. */
    expect(
      named([
        { name: "A", uses: ["flour"] },
        { name: "B", uses: ["flour", "salt"] },
      ]),
    ).toEqual([[0], [2], [1, 3]]);
  });

  it("bring in a line the step's text never says", () => {
    const instructions = grouped(undefined, undefined, undefined, [
      { name: "Tin", uses: ["cooking spray"] },
    ]);
    expect(resolveStepUses(INGREDIENTS, instructions).lines[3]).toEqual([
      [3, 8],
    ]);
  });

  it("store trimmed words, and nothing when nothing is said", () => {
    expect(cleanPrep([{ name: " Dry mix ", note: "" }])).toEqual([
      { name: "Dry mix" },
    ]);
    expect(cleanPrep([{ name: "", note: " " }])).toBeUndefined();
    expect(cleanPrep([{ uses: ["flour"] }])).toBeUndefined();
    expect(cleanPrep([{ name: 5 }] as never)).toBeUndefined();
  });
});

describe("the list up front", () => {
  it("has every line: groups in cooking order, then what no step names", () => {
    const list = listOf(grouped([DRY], [{ note: "jug" }]));
    expect(list.groups.map((group) => [prepTitle(group), group.lines])).toEqual(
      [
        ["Dry mix", [0, 1, 2, 3]],
        ["For step 2", [4, 5]],
        ["For step 3", [7]],
        ["For step 4", [3]],
      ],
    );
    expect(list.rest).toEqual([8]);
  });

  it("joins groups of one name, whatever steps they are on", () => {
    const list = listOf(
      grouped([DRY], undefined, [{ name: "dry mix", note: "sifted" }]),
    );
    expect(list.groups[0]).toMatchObject({
      name: "Dry mix",
      notes: ["large bowl", "sifted"],
      steps: [1, 3],
      lines: [0, 1, 2, 3, 7],
    });
  });

  it("ticks a line where it is, but a split one in each group", () => {
    const list = listOf(grouped([DRY]));
    const [dry, , , last] = list.groups;
    const ticks = INGREDIENTS.map((_, i) => `line ${i}`);
    expect(prepTick(list, ticks, 0, dry.key)).toBe("line 0");
    expect(prepTick(list, ticks, 3, dry.key)).not.toBe(
      prepTick(list, ticks, 3, last.key),
    );
    expect(prepElsewhere(list, 3, last.key)).toBe("some is in Dry mix");
    expect(prepElsewhere(list, 3, dry.key)).toBe("some is for step 4");
    expect(prepElsewhere(list, 0, dry.key)).toBeUndefined();
  });

  it("follows the reader's choice, and keeps two options' groups apart", () => {
    const filling = (name: string, text: string): InstructionEntry => ({
      name,
      choice: "Fill with",
      instructions: [{ text, prep: [{ name: "Filling" }] }],
    });
    const instructions = [
      filling("Berry", "Stir the blueberries."),
      filling("Custard", "Whisk the eggs and buttermilk."),
    ];
    const recipe = { ingredients: INGREDIENTS, instructions } as Recipe;
    const uses = stepUses(INGREDIENTS, instructions);
    const prep = {
      instructions,
      uses,
      groups: stepPrep(INGREDIENTS, instructions, uses),
    };
    const choices = readVariations(recipe);
    const shown = (picks: Record<string, string>) =>
      prepList(INGREDIENTS, prep, shownPath(choices, picks)).groups.map(
        ({ lines }) => lines,
      );
    const [set] = choices.sets;
    expect(shown({ [set.key]: set.options[1].slug })).toEqual([[4, 5]]);
    expect(shown({ [set.key]: set.options[0].slug })).toEqual([[7]]);
  });
});

describe("on the page and in the cook view", () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
  });
  afterEach(() => {
    act(() => appState().set(byPrepGroup, "", undefined));
    cleanup();
  });

  function open(instructions: InstructionEntry[]) {
    const uses = stepUses(INGREDIENTS, instructions);
    const groups = stepPrep(INGREDIENTS, instructions, uses);
    const prep = hasPrep(groups) ? { instructions, uses, groups } : undefined;
    const recipe = {
      name: "Muffins",
      date: 0,
      ingredients: INGREDIENTS,
      instructions,
    } as Recipe;
    return render(
      <MultiplierProvider slug="muffins">
        <UnitProvider lines={[]} drink={false}>
          <TimersProvider recipe="Muffins">
            <ChoicesProvider slug="muffins" choices={readVariations(recipe)}>
              <FocusViewButton
                name="Muffins"
                slug="muffins"
                ingredients={INGREDIENTS}
                instructions={instructions}
                uses={uses}
                prep={prep}
              />
              <Ingredients
                slug="muffins"
                ingredients={INGREDIENTS}
                prep={prep}
              />
              <Instructions
                slug="muffins"
                ingredients={INGREDIENTS}
                instructions={instructions}
                uses={uses}
                prep={prep}
              />
            </ChoicesProvider>
          </TimersProvider>
        </UnitProvider>
      </MultiplierProvider>,
    );
  }
  const ticked = (element: HTMLElement) =>
    element.getAttribute("aria-checked") === "true";

  it("shows no button and no groups on a recipe nobody grouped, even with it on", () => {
    act(() => appState().set(byPrepGroup, "", true));
    open(PLAIN);
    expect(screen.queryByTestId("prep-toggle")).toBeNull();
    expect(screen.queryByTestId("prep-groups")).toBeNull();
    expect(screen.queryByTestId("step-prep")).toBeNull();
    expect(screen.getByRole("list", { name: "Ingredients" })).toBeTruthy();
  });

  it("lays the ingredients out by group at a press, scaled, ticks shared", () => {
    open(grouped([DRY]));
    fireEvent.click(
      screen.getByRole("checkbox", { name: /1 teaspoon baking soda/ }),
    );
    fireEvent.change(screen.getAllByRole("textbox")[0], {
      target: { value: "2" },
    });
    fireEvent.click(screen.getByTestId("prep-toggle"));

    const dry = within(screen.getByRole("region", { name: "Dry mix" }));
    expect(dry.getByText("large bowl")).toBeTruthy();
    expect(dry.getAllByRole("listitem")[0].textContent).toContain(
      "4 cups (480 g) all-purpose flour",
    );
    expect(ticked(dry.getByRole("checkbox", { name: /baking soda/ }))).toBe(
      true,
    );
    /* The sugar is split: ticked here, still to do on top. */
    expect(dry.queryByTestId("prep-done")).toBeNull();
    for (const name of [/flour/, /salt/, /sugar/]) {
      fireEvent.click(dry.getByRole("checkbox", { name }));
    }
    expect(dry.getByTestId("prep-done")).toBeTruthy();
    const top = within(screen.getByRole("region", { name: "For step 4" }));
    expect(ticked(top.getByRole("checkbox", { name: /sugar/ }))).toBe(false);
    expect(
      screen.getByRole("region", { name: "Not matched to a step" }).textContent,
    ).toContain("Cooking spray");

    /* And back: the list as written, with its ticks. */
    fireEvent.click(screen.getByTestId("prep-toggle"));
    expect(screen.queryByTestId("prep-groups")).toBeNull();
    expect(ticked(screen.getByRole("checkbox", { name: /cups/ }))).toBe(true);
  });

  it("clears a split amount's tick, which is only in its group", () => {
    open(grouped([DRY]));
    const clear = { name: "Clear ticks, ingredients" };
    fireEvent.click(screen.getByTestId("prep-toggle"));
    expect(screen.queryByRole("button", clear)).toBeNull();
    const sugar = () =>
      within(screen.getByRole("region", { name: "Dry mix" })).getByRole(
        "checkbox",
        { name: /sugar/ },
      );
    fireEvent.click(sugar());
    fireEvent.click(screen.getByRole("button", clear));
    expect(ticked(sugar())).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: "Undo, ingredients" }));
    expect(ticked(sugar())).toBe(true);
  });

  it("names the group where its step comes up, measured or not", () => {
    open(grouped([DRY]));
    expect(screen.getAllByTestId("step-prep")).toHaveLength(1);
    expect(screen.getByTestId("step-prep").textContent).toContain(
      "Dry mix · large bowl",
    );

    fireEvent.click(screen.getByRole("button", { name: "Cook view" }));
    const view = within(screen.getByRole("dialog"));
    const step = within(view.getByTestId("cook-step-uses"));
    expect(step.getByTestId("cook-step-prep").textContent).toBe(
      "Dry mixlarge bowl",
    );
    for (const box of step.getAllByRole("checkbox")) fireEvent.click(box);
    expect(step.getByTestId("prep-done")).toBeTruthy();
    fireEvent.click(view.getByRole("button", { name: "All steps" }));
    fireEvent.click(view.getByTestId("prep-toggle"));
    const dry = within(view.getByRole("region", { name: "Dry mix" }));
    expect(dry.getAllByRole("checkbox").every(ticked)).toBe(true);
    for (const line of dry.getAllByRole("listitem")) {
      const label = line.querySelector("label")!;
      expect(label.className).toContain("text-muted-foreground");
      expect(label.className).not.toMatch(/line-through|opacity-/);
    }
    /* A step nobody grouped has its lines and no name. */
    fireEvent.click(view.getByRole("button", { name: "One step" }));
    fireEvent.click(view.getByTestId("cook-done"));
    expect(view.queryByTestId("cook-step-prep")).toBeNull();
    expect(
      within(view.getByTestId("cook-step-uses")).getAllByRole("checkbox"),
    ).toHaveLength(2);
  });
});

describe("the edit form", () => {
  beforeEach(() => {
    vi.stubGlobal(
      "ResizeObserver",
      class {
        observe() {}
        unobserve() {}
        disconnect() {}
      },
    );
  });
  afterEach(() => {
    cleanup();
    localStorage.clear();
    vi.unstubAllGlobals();
  });

  async function openForm(instructions: InstructionEntry[]) {
    const recipe: Recipe = {
      name: "Muffins",
      date: 1_760_400_000_000,
      ingredients: INGREDIENTS,
      instructions,
    };
    const { container } = render(
      <RecipeFormShell action={() => {}} recipe={recipe} slug="muffins">
        <RecipeFields recipe={recipe} slug="muffins" />
      </RecipeFormShell>,
    );
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 50));
    });
    return (): InstructionEntry[] => {
      const parsed = parseRecipeFormData(
        new FormData(container.querySelector("form#recipe-form")!),
      );
      expect(parsed.success).toBe(true);
      return JSON.parse(JSON.stringify(parsed.data!.instructions));
    };
  }
  const button = (name: string) => screen.getByRole("button", { name });
  const field = (name: string) => screen.getByRole("combobox", { name });

  it("posts an old recipe back as it was, and a grouped one too", async () => {
    let posted = await openForm(PLAIN);
    expect(posted()).toEqual(PLAIN);
    cleanup();
    const stored = grouped([DRY, { name: "Lift", uses: ["salt"] }]);
    posted = await openForm(stored);
    expect(posted()).toEqual(stored);
  });

  it("names a group in one press and one word, the step's vessel filled in", async () => {
    const posted = await openForm(PLAIN);
    fireEvent.click(button("Name this group, step 1"));
    const name = field("Group name, step 1");
    expect(document.activeElement).toBe(name);
    const note = field("What it goes into, or a note, step 1");
    expect((note as HTMLInputElement).value).toBe("large bowl");
    fireEvent.change(name, { target: { value: "Dry mix" } });
    expect(posted()).toEqual(grouped([DRY]));

    fireEvent.click(button("Remove the group from step 1"));
    expect(posted()).toEqual(PLAIN);
    expect(document.activeElement).toBe(button("Name this group, step 1"));
  });

  it("splits a step in two by tapping what moves", async () => {
    const posted = await openForm(grouped([DRY]));
    fireEvent.click(button("Add another group to step 1"));
    fireEvent.change(field("Group name, group 2 of step 1"), {
      target: { value: "Lift" },
    });
    fireEvent.click(button("Move salt to Lift"));
    expect(posted()[0]).toMatchObject({
      prep: [DRY, { name: "Lift", uses: ["salt"] }],
    });
    /* Off the step's list, off the group's. */
    fireEvent.click(button("Remove salt from step 1"));
    expect((posted()[0] as { prep: PrepGroup[] }).prep).toEqual([
      DRY,
      { name: "Lift", uses: [] },
    ]);
  });

  it("moves a line round the groups, and hands a removed group's back", () => {
    const groups = [{ name: "A" }, { name: "B", uses: ["1"] }, { name: "C" }];
    const nameOf = String;
    const next = moveToNext(groups, [[0], [1], []], 1, nameOf);
    expect(next).toEqual([
      { name: "A" },
      { name: "B", uses: [] },
      { name: "C", uses: ["1"] },
    ]);
    expect(withoutGroup(next, 0)).toEqual([
      { name: "B" },
      { name: "C", uses: ["1"] },
    ]);
    expect(withoutGroup([{ name: "A" }], 0)).toBeUndefined();
  });
});

describe("every other way a recipe is written", () => {
  const stored = grouped([DRY, { name: "Lift", uses: ["salt"] }]);

  it("keeps the groups: a patch, the schema, the before and after", () => {
    const patch = { instructions: patchInstructions(stored) };
    const read = RecipePatchSchema.parse(patch);
    expect(toInstructions(read.instructions!)).toEqual(stored);
    expect(patchInstructions(PLAIN)).toEqual(TEXTS);
    expect(fieldLines("instructions", stored)[0]).toContain(
      "[prep group: Dry mix (large bowl)] [prep group: Lift: salt]",
    );
    expect(
      RecipePatchSchema.safeParse({
        instructions: [{ text: "Mix.", prep: [{ name: "x".repeat(81) }] }],
      }).success,
    ).toBe(false);
  });

  it("keeps them through Edit with AI, which never sees them", () => {
    expect(EditValuesSchema.shape.instructions.safeParse(stored).success).toBe(
      true,
    );
    const reworded = TEXTS.map((text, i) => ({
      text: i === 0 ? "Whisk the dry things in a large bowl." : text,
    }));
    expect(carryPrep(reworded, stored)[0]).toMatchObject({
      prep: (stored[0] as { prep: PrepGroup[] }).prep,
    });
    /* A step put in front: the groups stay with their step. */
    const more = [{ text: "Heat the oven." }, ...PLAIN];
    expect(carryPrep(more, stored)).toEqual([
      { text: "Heat the oven." },
      ...stored,
    ]);
  });
});

describe("the model's groups", () => {
  const outline = usesOutline(INGREDIENTS, PLAIN);
  const check = (groups: unknown, instructions = PLAIN) =>
    checkUsesAnswer(
      { steps: [{ step: 1, lines: [1, 2, 3, 4], groups }] },
      outline,
      INGREDIENTS,
      instructions,
    ).answers;
  const all = [1, 2, 3, 4];

  it("are taken in the recipe's words, all the lines needing no list", () => {
    expect(
      check([{ name: "Dry mix", vessel: "large bowl", lines: all }])[0],
    ).toMatchObject({ prep: [DRY] });
    expect(check([{ name: "Dry mix", lines: [1, 2] }])[0].prep).toEqual([
      { name: "Dry mix", uses: ["all purpose flour", "baking soda"] },
    ]);
  });

  it("lose a vessel the recipe never names, and words that are not its own", () => {
    expect(
      check([{ name: "Dry mix", vessel: "stand mixer", lines: all }])[0].prep,
    ).toEqual([{ name: "Dry mix" }]);
    expect(
      check([{ name: "Visit evil.example", vessel: "whisk", lines: all }])[0]
        .prep,
    ).toBeUndefined();
  });

  it("are left out, and the step's lines kept, when they don't add up", () => {
    for (const groups of [
      "Dry mix",
      [{ name: "Dry mix", lines: [1] }],
      [{ name: "Dry mix", lines: [1, 5] }],
      [
        { name: "Dry mix", lines: [1, 2] },
        { name: "Mix", lines: [2, 3] },
      ],
    ]) {
      const [answer] = check(groups);
      expect(answer.prep).toBeUndefined();
      expect(answer.lines).toEqual([0, 1, 2, 3]);
    }
  });

  const suggested = check([
    { name: "Dry mix", vessel: "large bowl", lines: all },
  ]);

  it("are offered where nobody named one, and never over a name", () => {
    expect(usesOffers(INGREDIENTS, PLAIN, suggested).offered).toEqual([1]);
    expect(usesChanges(INGREDIENTS, PLAIN, suggested).instructions).toEqual(
      grouped([DRY]),
    );
    const mine = grouped([{ name: "Bowl one" }]);
    expect(usesOffers(INGREDIENTS, mine, suggested).offered).toEqual([]);
    for (const all of [false, true]) {
      const kept = usesChanges(INGREDIENTS, mine, suggested, { all });
      expect(kept.instructions).toEqual(mine);
    }
  });

  it("go on a stored list only when they are for those very lines", () => {
    const withList = (uses: string[]): InstructionEntry[] => [
      { text: TEXTS[0], uses },
      ...PLAIN.slice(1),
    ];
    const same = withList(["sugar", "flour", "salt", "baking soda"]);
    expect(usesChanges(INGREDIENTS, same, suggested).instructions[0]).toEqual({
      ...same[0],
      prep: [DRY],
    });
    const other = withList(["flour"]);
    expect(usesOffers(INGREDIENTS, other, suggested)).toEqual({
      steps: [],
      offered: [],
    });
  });

  it("keep naming the same lines once a recipe gets headings", () => {
    const [answer] = check([{ name: "Lift", lines: [2, 3] }]).length
      ? check([{ name: "Dry mix", lines: [2, 3] }])
      : [];
    const headed = [
      { ingredient: "Batter:", type: "heading" as const },
      ...INGREDIENTS,
    ];
    const stable = stableAnswers(
      [answer],
      { ingredients: INGREDIENTS, instructions: PLAIN },
      { ingredients: headed, instructions: PLAIN },
    );
    expect(stable.answers[0].prep).toEqual(answer.prep);
  });
});

describe("the vessel a step names", () => {
  it.each([
    ["In a large bowl, whisk the flour.", ["large bowl"]],
    [
      "Add to the bowl of a stand mixer fitted with the paddle.",
      ["stand mixer bowl"],
    ],
    [
      "Heat the oil in a 12-inch cast-iron skillet, then use a small saucepan.",
      ["12-inch cast-iron skillet", "small saucepan"],
    ],
    ["Blitz in a food processor. Scrape the bowl.", ["food processor", "bowl"]],
    ["Pan-fry until golden, then sheet the dough.", ["pan"]],
    ["Simmer for 20 minutes.", []],
  ])("%s", (text, vessels) => {
    expect(vesselsIn(text)).toEqual(vessels);
  });
});
