/**
 * Which kitchen tools a recipe uses, read from its own words when the index
 * is built (`buildIndexValue`), for the search's `tool:` and "no mixer".
 *
 * Steps are too big for a browser to fetch for this, and a list of ids is
 * not. The rules are plain and meant to err on the side of "needed", because
 * a recipe wrongly offered to someone with no mixer is worse than one missed:
 *
 * - a tool the steps name is needed, and so is one the name or a tag says;
 * - one offered beside another way ("a hand mixer or a whisk", "if you don't
 *   have a food processor, grate it") is used, but not needed, and is kept
 *   with a `?`;
 * - so is one that only some of the recipe's own methods use ("Slow cooker:
 *   …", "Stovetop: …"), and one that only a note or the description names;
 * - "no mixer needed" and "instead of a blender" are not uses at all.
 */
import { flatSteps } from "../components/Form/Instructions/stepChecks";
import type { InstructionEntry, Recipe } from "../controller/types";
import {
  KITCHEN_TOOLS,
  OPTIONAL_MARK,
  kitchenTool,
  toolWords,
} from "./kitchenTools";
import { cleanNotes } from "./recipeNotes";
import { stepPlainText } from "./stepPlainText";

/** Ways a recipe says a tool besides its names. Matched on `toolWords`. */
const MORE_WAYS: Readonly<Record<string, readonly string[]>> = {
  "pressure-cooker": ["pressure cook(?:s|ed|ing)?"],
  "air-fryer": ["air fry(?:ing)?"],
  mixer: [
    /* "a stand or hand mixer": either, so a mixer and no one kind. */
    "(?:hand|handheld|hand held|stand|standing) or (?:an? )?(?:hand|handheld|hand held|stand|standing) mixer",
    "electric (?:hand |stand )?(?:mixer|beater)s?",
  ],
  "stand-mixer": [
    "dough hook",
    "paddle attachment",
    "whisk attachment",
    "electric stand mixer",
  ],
  "hand-mixer": ["electric hand mixer"],
  "food-processor": ["processor"],
  blender: ["vitamix"],
  grill: ["grilling"],
  "ice-cream-maker": ["ice cream freezer"],
  microwave: ["microwaving"],
  oven: ["bake", "broil", "broiler"],
};

/** Words after a name that make it something else. */
const NOT_BEFORE: Readonly<Record<string, string>> = {
  grill: " (?:pan|marks?|seasoning|rub)\\b",
  oven: " (?:proof|safe|mitts?|gloves?|dried|fries)\\b",
  smoker: " box\\b",
};

const FINDERS = KITCHEN_TOOLS.flatMap((tool) => {
  const ways = [
    ...tool.names.map((name) => `${name}s?`),
    ...(MORE_WAYS[tool.id] ?? []),
  ];
  const not = NOT_BEFORE[tool.id];
  return {
    id: tool.id,
    pattern: new RegExp(
      `\\b(?:${ways.sort((a, b) => b.length - a.length).join("|")})\\b${not ? `(?!${not})` : ""}`,
      "g",
    ),
  };
});

interface Mention {
  id: string;
  start: number;
  end: number;
  text: string;
}

/** The tools named in one sentence, the longest name where two overlap. */
function mentionsIn(sentence: string): Mention[] {
  const found: Mention[] = [];
  for (const { id, pattern } of FINDERS) {
    for (const match of sentence.matchAll(pattern)) {
      found.push({
        id,
        start: match.index,
        end: match.index + match[0].length,
        text: match[0],
      });
    }
  }
  const kept = found.filter(
    (one) =>
      !found.some(
        (other) =>
          other !== one &&
          other.start <= one.start &&
          other.end >= one.end &&
          other.end - other.start > one.end - one.start,
      ),
  );
  /* "Bake on the grill", "bake cycle": the verb is the other tool's. */
  const elsewhere = kept.some(({ id }) => id !== "oven" && COOKS.has(id));
  return kept
    .filter(
      ({ text, start, end }) =>
        !(elsewhere && text === "bake") ||
        /^,? or\b/.test(sentence.slice(end)) ||
        /\bor $/.test(sentence.slice(0, start)),
    )
    .sort((a, b) => a.start - b.start);
}

const COOKS = new Set([
  "slow-cooker",
  "pressure-cooker",
  "air-fryer",
  "bread-machine",
  "grill",
  "smoker",
  "microwave",
  "waffle-iron",
]);

const ARTICLE = "(?:(?:a|an|the|your|any|my) )?";
const NOT_A_USE = new RegExp(
  "\\b(?:no|without|instead of|rather than|not need|not use|not require|dont need|dont use|doesnt need|doesnt require|never use)" +
    `(?: need for| using| having| to use)? ${ARTICLE}(?:electric |fancy |special )?$`,
);
const IF_YOU_LACK = new RegExp(
  `\\b(?:if you (?:do not|dont) (?:have|own)|dont have|do not have|no access to)(?: access to)? ${ARTICLE}(?:\\w+ ){0,2}$`,
);
/* Right before the tool: "sprinkle with sugar if you like" is no such thing. */
const SAID_OPTIONAL = new RegExp(
  "\\b(?:if (?:youre |you are )?using|if you have|optionally(?: use| using)?|" +
    "you can (?:also )?use|alternatively,?(?: \\w+){0,5}|" +
    `(?:can|could|may) also(?: \\w+){0,6}) ${ARTICLE}(?:\\w+ )?$`,
);
const SAID_OPTIONAL_AFTER =
  /^(?: skillet| pan)?,? (?:optional|recommended|preferred|works|is (?:best|ideal|great)|if you have)\b/;
/** A mixer's own parts, which say little about which mixer. */
const MIXER_PART = /attachment|hook/;
const NEXT_WAY = /^(?:alternatively|or|you (?:can|could) (?:also|instead))\b/;

/** Ways to do without: hands, plain tools, a pot on the stove. */
const OTHER_WAY =
  /\b(?:by hand|your hands?|hands|whisk(?! attachment)|(?:wooden |large |slotted )?spoon|spatula|fork|knife|bowl|jar|masher|grater|mortar|pestle|rolling pin|mallet|sieve|ricer|pastry cutter|stove ?top|stove|saucepan|skillet|frying pan|pan|pot|kettle|chop|grate|mash|stir|shake|smoker|bag)\b/;
/** What follows an "or" that is no other way: "or until", "or 6 minutes". */
const NO_OTHER_WAY =
  /^(?:until|so|more|less|longer|as|if|when|about|up to|at|just|two|three|four|five|ten|\d)\b/;

interface Beside {
  /** Offered as one of several ways. */
  choice: boolean;
  /** One of them needs none of these tools' kind. */
  without: boolean;
}

const rootOf = (id: string) => kitchenTool(id)?.of ?? id;

/** What an oven's place can be taken by: "a 9x13 or loaf pan" is not it. */
const NO_OVEN_WAY = /\b(?:stove ?top|stove)\b/;

/** The other ways a sentence offers beside one of its mentions. */
function besides(sentence: string, mention: Mention, all: Mention[]): Beside {
  const before = sentence.slice(0, mention.start);
  const after = sentence.slice(mention.end);
  const result: Beside = { choice: false, without: false };
  const oven = mention.id === "oven";
  const weigh = (from: number, to: number) => {
    const words = sentence.slice(from, to);
    const others = all.filter(
      (other) =>
        other.id !== mention.id &&
        other.start >= from &&
        other.end <= to &&
        (!oven || COOKS.has(other.id) || other.id === "kitchen-torch"),
    );
    const plain = (oven ? NO_OVEN_WAY : OTHER_WAY).test(words);
    if (others.length === 0 && !plain) return;
    result.choice = true;
    if (plain || others.some(({ id }) => rootOf(id) !== rootOf(mention.id))) {
      result.without = true;
    }
  };
  /* "… a mixer (or by hand)", "blender or food processor". */
  for (const match of after.matchAll(/\bor,? /g)) {
    if (match.index > 60) break;
    const from = match.index + match[0].length;
    const rest = after.slice(from);
    if (NO_OTHER_WAY.test(rest)) continue;
    /* The attachments of the one mixer: "fitted with the paddle or whisk". */
    if (/^(?:\w+ ){0,3}(?:attachment|hook|blade|beaters?)\b/.test(rest))
      continue;
    const start = mention.end + from;
    weigh(start, Math.min(sentence.length, start + 45));
  }
  /* "By hand or with a mixer": what came before it is the other way. */
  const or = /\bor,? (?:\w+ ){0,4}$/.exec(before);
  if (or && !NO_OTHER_WAY.test(before.slice(or.index + 3).trim())) {
    weigh(0, or.index);
    /* "Whisk until smooth, or use a blender": a way with no tool named. */
    if (!result.choice && !oven) {
      result.choice = true;
      result.without = true;
    }
  }
  return result;
}

/** A tool's id → whether the recipe needs it (else it only may be used). */
type Uses = Map<string, boolean>;

interface Reading {
  uses: Uses;
  /** Tools the text says how to do without, whoever names them. */
  spared: Set<string>;
}

function add(uses: Uses, id: string, needed: boolean): void {
  uses.set(id, needed || uses.get(id) === true);
}

/** Every id of one kind: the mixer, the stand mixer and the hand mixer. */
function kindOf(id: string): string[] {
  const root = rootOf(id);
  return KITCHEN_TOOLS.filter((tool) => rootOf(tool.id) === root).map(
    (tool) => tool.id,
  );
}

/** "Beat on medium speed": a mixer, though the step names none. */
const SPEED =
  /\b(?:on|at) (?:the )?(?:low|medium|high|lowest|highest|slow)(?: (?:to |or )?(?:low|medium|high))* speed\b/;
const BEATS = /\b(?:beat|cream|whip|whisk|mix|knead)(?:ing)?\b/;

/** What the steps say, sentence by sentence, in order. */
function readTexts(texts: readonly string[], { drink = false } = {}): Reading {
  const uses: Uses = new Map();
  /* Kinds a step gave another way for: "the mixer" later is the same one. */
  const eased = new Set<string>();
  const spared = new Set<string>();
  for (const text of texts) {
    let last: string[] = [];
    for (const raw of text.split(/(?<=[.!?;])\s+|\n+/)) {
      const sentence = toolWords(raw.replace(/\//g, " or "))
        .replace(/[()]/g, " ")
        .replace(/\s+/g, " ")
        .trim();
      if (!sentence) continue;
      const mentions = mentionsIn(sentence).filter(
        /* A drink's "mixer" is the tonic. */
        ({ id, text: said }) =>
          !(drink && id === "mixer" && /^mixers?$/.test(said)),
      );
      if (NEXT_WAY.test(sentence) && OTHER_WAY.test(sentence)) {
        for (const id of last) for (const each of kindOf(id)) spared.add(each);
      }
      const here: string[] = [];
      for (const mention of mentions) {
        const before = sentence.slice(0, mention.start);
        /* "If you don't have a stand mixer, use a hand mixer": the one is
           spared, and all its kind when the other way needs none. */
        if (IF_YOU_LACK.test(before)) {
          spared.add(mention.id);
          if (OTHER_WAY.test(sentence.slice(mention.end))) {
            for (const id of kindOf(mention.id)) spared.add(id);
          }
          continue;
        }
        if (NOT_A_USE.test(before)) continue;
        const beside = besides(sentence, mention, mentions);
        const optional =
          beside.choice ||
          SAID_OPTIONAL.test(before) ||
          SAID_OPTIONAL_AFTER.test(sentence.slice(mention.end)) ||
          /\b(?:preferably|ideally)(?: \w+){0,2} $/.test(before);
        const root = rootOf(mention.id);
        if (MIXER_PART.test(mention.text) && uses.has(root)) {
          /* "A hand mixer or a stand mixer with the paddle attachment". */
          add(uses, mention.id, false);
          if (beside.without && /\bhands?\b/.test(sentence)) {
            spared.add(root).add(mention.id);
          }
          continue;
        }
        if (beside.without) eased.add(root);
        const again =
          eased.has(root) && /\b(?:the|your)(?: \w+)? $/.test(before);
        here.push(mention.id);
        add(uses, mention.id, !optional && !again);
        if (root !== mention.id) {
          const sameKind = beside.choice && !beside.without;
          add(uses, root, (!optional || sameKind) && !again);
        }
      }
      if (
        mentions.length === 0 &&
        SPEED.test(sentence) &&
        BEATS.test(sentence) &&
        !uses.has("blender") &&
        !uses.has("food-processor") &&
        !uses.has("mixer")
      ) {
        add(uses, "mixer", true);
      }
      last = here;
    }
  }
  return { uses, spared };
}

/** Of several ways to make it, what every one of them needs. */
function eitherOf(ways: readonly Uses[]): Uses {
  const uses: Uses = new Map();
  for (const way of ways) {
    for (const id of way.keys()) {
      uses.set(
        id,
        ways.every((each) => each.get(id) === true),
      );
    }
  }
  return uses;
}

const METHOD_WORDS = /\b(?:stove ?top|by hand|no knead|method)\b/;

/** A section or step that is one whole way to make it, by its heading. */
function namesMethod(heading: string): boolean {
  const words = toolWords(heading);
  return METHOD_WORDS.test(words) || mentionsIn(words).length > 0;
}

/** "Slow cooker: add everything …", "To make in the oven: …". */
function stepHeading(text: string): string | undefined {
  const heading = /^([^:.!?]{3,60}):\s/.exec(text)?.[1];
  return heading && namesMethod(heading) ? heading : undefined;
}

const textsOf = (entry: InstructionEntry) =>
  flatSteps([entry])
    .map((step) => stepPlainText(step.text))
    .filter(Boolean);

function readInstructions(
  instructions: readonly InstructionEntry[],
  options: { drink: boolean },
  spared: Set<string>,
): Uses[] {
  const always: string[] = [];
  const methods: string[][] = [];
  const choices = new Map<string, string[][]>();
  const headed = instructions.filter(
    (entry) =>
      "instructions" in entry && !entry.choice && namesMethod(entry.name ?? ""),
  );
  for (const entry of instructions) {
    const texts = textsOf(entry);
    if ("instructions" in entry && entry.choice) {
      const set = choices.get(entry.choice) ?? [];
      set.push([entry.name ?? "", ...texts]);
      choices.set(entry.choice, set);
    } else if (headed.length > 1 && headed.includes(entry)) {
      methods.push([(entry as { name: string }).name, ...texts]);
    } else {
      /* A section's own name counts too: "In the food processor". */
      if ("instructions" in entry && entry.name) always.push(entry.name);
      for (const text of texts) {
        if (stepHeading(text)) methods.push([text]);
        else always.push(text);
      }
    }
  }
  const read = (texts: readonly string[]) => {
    const reading = readTexts(texts, options);
    for (const id of reading.spared) spared.add(id);
    return reading.uses;
  };
  return [
    read(always),
    /* One method beside the ordinary steps is an extra way to make it. */
    eitherOf([
      ...methods.map(read),
      ...(methods.length === 1 ? [new Map()] : []),
    ]),
    ...[...choices.values()].map((set) => eitherOf(set.map(read))),
  ];
}

/** Lines under an "Equipment" heading, or that start with the word. */
function equipmentLines(recipe: Pick<Recipe, "ingredients">): string[] {
  const lines: string[] = [];
  let under = false;
  for (const { type, ingredient } of recipe.ingredients ?? []) {
    const line = stepPlainText(ingredient ?? "");
    const names = /^(?:special |optional )?(?:equipment|tools?)\b/i.test(line);
    if (type === "heading") under = names;
    else if (under || names) lines.push(line);
  }
  return lines;
}

/**
 * The recipe's tools, in the vocabulary's order: an id for each it needs,
 * the id with a `?` for each it can do without. Empty when it names none.
 */
export function recipeTools(
  recipe: Pick<
    Recipe,
    | "name"
    | "description"
    | "tags"
    | "ingredients"
    | "instructions"
    | "notes"
    | "drink"
  >,
): string[] {
  const options = { drink: recipe.drink !== undefined };
  const uses: Uses = new Map();
  const spared = new Set<string>();
  const take = (from: Uses) => {
    for (const [id, needed] of from) add(uses, id, needed);
  };
  readInstructions(recipe.instructions ?? [], options, spared).forEach(take);
  take(readTexts(equipmentLines(recipe)).uses);
  if (recipe.drink?.method === "blend") add(uses, "blender", true);
  for (const tag of recipe.tags ?? []) {
    const words = toolWords(tag);
    const named = KITCHEN_TOOLS.find(({ names }) => names.includes(words));
    /* A tag also marks a recipe that *can* be made so: the steps decide. */
    if (!named) continue;
    for (const id of [named.id, rootOf(named.id)]) {
      if (!uses.has(id)) uses.set(id, true);
    }
  }
  take(readTexts([recipe.name ?? ""], options).uses);
  /* A tool only a note or the description names is another way to make it,
     and what they spare is spared. */
  const notes = readTexts(
    [recipe.description ?? "", ...cleanNotes(recipe.notes)].map(stepPlainText),
    options,
  );
  for (const id of notes.uses.keys()) add(uses, id, false);
  for (const id of [...spared, ...notes.spared]) {
    if (uses.has(id)) uses.set(id, false);
  }
  return KITCHEN_TOOLS.filter(({ id }) => uses.has(id)).map(({ id }) =>
    uses.get(id) ? id : id + OPTIONAL_MARK,
  );
}
