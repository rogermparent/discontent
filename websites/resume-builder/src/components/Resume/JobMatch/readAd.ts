import { KNOWN_TERMS } from "./knownTerms";
import { findWay, readWay, readWords, type Way, type Word } from "./words";

/** Something the ad asks for, by name. */
export interface AdTerm {
  /** As the ad writes it. */
  label: string;
  ways: Way[];
  /** How many times the ad says it. */
  count: number;
  /** Only ever asked for as a bonus. */
  nice: boolean;
  /** The first sentence that says it. */
  said: string;
}

export interface AdReading {
  terms: AdTerm[];
  /** Ordinary words the ad leans on, most used first. */
  words: { label: string; key: string }[];
  /** What no word on a resume can settle: years, degrees, licences, travel. */
  checks: string[];
  /** Headings whose text was left out, such as "Benefits". */
  skipped: string[];
}

const words = (list: string) => new Set(list.trim().split(/\s+/));
const keys = (list: string) =>
  new Set([...words(list)].map((word) => readWords(word)[0].key));

/** Never part of a skill's name. */
const STOP = keys(`
a an the and or nor but if then than so as at by for from in into of off on
onto out over per through to under up upon via with within without across
between among about above after again against all also am any are be because
been before being below beyond both can could did do does doing down during
each either else etc every few had has have having he her here hers him his
how i is it its itself just like may me might more most much must my need no
not now one only other others our ours own same shall she should since some
such that their theirs them there these they this those three too two until us
use used using very was we well were what when where which while who whom whose
why will would yet you your yours e.g i.e eg ie including include plus minimum
least related similar relevant various multiple several new`);

/** Words of any ad, which say nothing about what this one asks for. */
const FILLER = keys(`
ability able advantage applicant application apply area aspect background basic
benefit best bonus business candidate career certificate certification certified chance colleague committed
company competitive comfortable common complex concept content culture current
daily day deep degree deliver demonstrated department desirable desired detail
develop diploma drive duty dynamic effective employee employer employment ensure
environment equivalent essential excellent exceptional exciting expected
experience expert expertise exposure familiar familiarity fast field
flexible full fundamental general good great growth hand hands help high
highly hire hiring hour ideal ideally impact important individual industry
interest interview join job junior key knowledge large level licence license
life location long look
looking love maintain make manner member minimum mission modern month nice
offer office opportunity opening organization package paced part passion
passionate people perform personal perk person plan plus position positive
practical preferred principle prior proactive process product professional
proficiency proficient program project proven provide qualification qualified
quality quickly range record remote report require required requirement
responsible responsibility result role salary school self senior service skill skilled
small solid someone specific standard start starter strong successful success
support system task team technical technique technology thing time tool top
track travel type understand understanding value variety vision want week work
working workplace world write year join`);

/** Names and abbreviations that are never a skill. */
const NOT_A_SKILL = words(`
january february march april may june july august september october november
december jan feb mar apr jun jul aug sep sept oct nov dec monday tuesday
wednesday thursday friday saturday sunday mon tue tues wed thu thurs fri sat
sun us usa u.s u.s.a uk eu nyc la dc est pst cst edt pdt am pm ceo cto cfo coo
vp svp llc inc ltd corp co pto eeo eoe ada llp faq asap tbd na id covid ok
north south east west new york jersey mexico hampshire carolina dakota
virginia california texas florida washington oregon colorado massachusetts
pennsylvania illinois ohio georgia michigan arizona tennessee indiana missouri
maryland wisconsin minnesota alabama louisiana kentucky oklahoma connecticut
utah iowa nevada arkansas mississippi kansas idaho nebraska hawaii maine
montana rhode delaware vermont alaska wyoming city state states united america
american i we you he she they our your bs ba bsc ma msc mba phd ged gpa`);

const NOT_READ =
  /^(?:our |the |company |employee |additional |what'?s )*(?:(?:benefits|perks|compensation|salary|pay)\b|what we (?:offer|provide)|we offer|what you(?:'|’)?ll get|why (?:join|work|you(?:'|’)ll love)|who we are|(?:story|mission|values|culture)\b|equal (?:employment )?opportunity|eeo|diversity|how to apply|to apply|application process|disclaimer|privacy|about (?!the (?:role|job|position|team|opportunity|work)|you\b|this))/i;
const NICE =
  /\b(?:nice[- ]to[- ]haves?|good to have|preferred|a plus|bonus|desir(?:ed|able)|ideally|an advantage|an asset)\b|^pluses\b/i;
const NICE_HEADING =
  /^(?:nice[- ]to[- ]haves?|good to have|preferred|bonus(?: points)?|pluses|desired|it(?:'|’)s a plus)\b/i;
const ASKS =
  /^(?:(?:job|key|core|main|minimum|basic|required|preferred|desired|essential|technical|additional|other|special|position|role|work|education|knowledge|experience|skills?|qualifications?|requirements?|responsibilities|duties|primary|your|our|the|and|&|\/|,)\s*)*(?:requirements?|qualifications?|responsibilities|duties|skills|experience|must[- ]haves?|role|position|job|opportunity|description|overview|summary)$|^(?:what|who|how) (?:you|we|makes)\b|^(?:you (?:have|bring|will|are)|you(?:'|’)(?:ll|re|ve)|about (?:you|the|this)|a? ?day in|day[- ]to[- ]day|the ideal)\b|^must[- ]have/i;
const FINE_PRINT =
  /equal opportunity|regardless of|without regard to|protected veteran|reasonable accommodation|e-verify|sexual orientation/i;
const CHECK =
  /\b(?:\d+\+?|one|two|three|four|five|six|seven|eight|nine|ten)\s*(?:(?:-|–|to|or more)\s*\d*\+?\s*)?(?:years?|yrs?)\b|\b(?:degree|diploma|ged|bachelor(?:'|’)?s?|master(?:'|’)s|ph\.?d|licen[cs]ed?|certifi(?:ed|cations?|cates?)|clearance|authori[sz]ed to work|visa|sponsorship|relocat\w*|on-?site|background check|drug (?:test|screen)\w*|weekends?|(?:night|evening|rotating) shifts?|\d+\s*(?:lbs?|pounds))\b|\btravel (?:up|required|to)\b|%\s*travel/i;

/** "experience with A, B and C": the list that follows. */
const LISTED =
  /\b(?:experience[ds]?|knowledge|proficien(?:t|cy)|familiar(?:ity)?|expertise|expert|skill(?:s|ed)|background|understanding|fluen(?:t|cy)|competen(?:t|ce|cy)|certified|certification|trained|training|comfortable)\b[^,.;:()]{0,30}?\b(?:with|in|of|using)\s+([^.;:()]{1,300})|\bincludes?\s+([^.;:()]{1,300})/gi;
const LIST_ENDS =
  /\s(?:to|that|which|who|while|for|at|is|are|was|within|across|through|from|on|when|where|required|preferred|helpful|desired|a plus)\b.*$/i;
const BETWEEN_ITEMS =
  /,|\/|\s&\s|\s+(?:and|or|as well as|including|such as|like)\s+/i;

const letters = (text: string) => /\p{L}/u.test(text);
const plainWord = ({ key }: Word) => STOP.has(key) || FILLER.has(key);

/** The words of one item of a list, or none when it isn't a skill's name. */
function itemWords(sentence: string, start: number, end: number): Word[] {
  const item = readWords(sentence.slice(start, end)).map((word) => ({
    ...word,
    start: word.start + start,
    end: word.end + start,
  }));
  while (item.length > 0 && plainWord(item[0])) item.shift();
  while (item.length > 0 && plainWord(item[item.length - 1])) item.pop();
  const isName =
    item.length > 0 &&
    item.length <= 3 &&
    item.every(({ key, text }) => !STOP.has(key) && !/^\d/.test(text)) &&
    item.some(({ text }) => text.length > 1 && letters(text)) &&
    !item.every(({ text }) => NOT_A_SKILL.has(text.toLowerCase()));
  return isName ? item : [];
}

/** The items of a list, by where they stand in the sentence. */
function* listItems(sentence: string, start: number, end: number) {
  const list = sentence.slice(start, end);
  let from = 0;
  while (from < list.length) {
    const rest = list.slice(from);
    const mark = BETWEEN_ITEMS.exec(rest);
    const length = mark ? mark.index : rest.length;
    yield [start + from, start + from + length] as const;
    if (!mark) return;
    from += length + mark[0].length;
  }
}

/** An abbreviation (GAAP) or a spelling no ordinary word has (TypeScript). */
const oddlySpelled = (text: string) =>
  /^\p{Lu}[\p{Lu}\p{N}&]+s?$/u.test(text) ||
  /^\p{L}.*(?:\p{Ll}\p{Lu}|\p{L}\p{N}|[+#]|[.]\p{L})/u.test(text);

interface Section {
  nice: boolean;
  /** Under a heading that asks for things, where a short line is one. */
  asks: boolean;
}

/** The ad's sentences that say something about the job. */
function readSentences(ad: string, readAll: boolean) {
  const sentences: (Section & { text: string })[] = [];
  const skipped: string[] = [];
  let section: Section = { nice: false, asks: false };
  let skipping = false;

  for (const raw of ad.split(/\r?\n/)) {
    const bullet = /^\s*(?:[-–—*•·●○◦▪■➤✓✔]|\d+[.)])\s*(?=\S)/u;
    const line = raw
      .replace(bullet, "")
      .replace(/https?:\/\/\S+|\S{1,64}@\S+/g, " ")
      .replace(/^#+\s*|\*\*/g, "")
      .trim();
    if (!letters(line)) continue;

    /* "Benefits: dental, vision" is a heading with its text beside it. */
    const colon = line.indexOf(":");
    const start = (colon > 0 ? line.slice(0, colon) : line).trim();
    const short = readWords(start).length <= 7 && !/[.!?,;]$/.test(start);
    const kind =
      !short || (bullet.test(raw) && colon < 0)
        ? undefined
        : NOT_READ.test(start)
          ? "left out"
          : ASKS.test(start) || NICE_HEADING.test(start)
            ? "asks"
            : undefined;
    if (kind === "left out") {
      if (!skipped.includes(start)) skipped.push(start);
      skipping = !readAll;
      section = { nice: false, asks: false };
    } else if (kind === "asks") {
      skipping = false;
      section = { nice: NICE.test(start), asks: true };
    }
    if (skipping || FINE_PRINT.test(line)) continue;

    /* A heading alone asks for nothing: "Required Skills". */
    const text = kind ? line.slice(colon > 0 ? colon + 1 : line.length) : line;
    for (const part of text.split(/(?<=[.!?;])\s+(?=[\p{Lu}\p{N}])/u)) {
      const sentence = part.trim();
      if (!letters(sentence)) continue;
      sentences.push({
        text: sentence,
        asks: section.asks,
        nice: section.nice || NICE.test(sentence),
      });
    }
  }
  return { sentences, skipped };
}

/**
 * What a job ad asks for, read by rules alone: skills known by name
 * (`knownTerms`), the person's own (`ownSkills`), what follows "experience
 * with", short lines under Requirements, and names and abbreviations. Text
 * about the company, the pay and the benefits is left out unless `readAll`.
 */
export function readAd(
  ad: string,
  {
    ownSkills = [],
    ignore = [],
    readAll = false,
  }: { ownSkills?: string[]; ignore?: string[]; readAll?: boolean } = {},
): AdReading {
  const { sentences, skipped } = readSentences(ad, readAll);
  const ignored = new Set(
    ignore.flatMap((name) => readWords(name).map(({ key }) => key)),
  );

  const known = KNOWN_TERMS.map(({ ways }) => ways);
  const inKnown = new Set(known.flat().map(({ keys }) => keys.join(" ")));
  for (const skill of ownSkills) {
    for (const part of skill.split(/[,;()|•]/)) {
      const way = readWay(part.trim().replace(/^!/, ""));
      const plain = way.keys.every((key) => STOP.has(key) || FILLER.has(key));
      if (plain || way.keys.length > 4 || inKnown.has(way.keys.join(" ")))
        continue;
      known.push([way]);
    }
  }
  /* The longest first, so "React Native" isn't read as "React". */
  const byLength = known
    .flatMap((ways) => ways.map((way) => ({ way, ways })))
    .sort((a, b) => b.way.keys.length - a.way.keys.length);

  const terms = new Map<Way[], AdTerm & { place: number }>();
  const found = new Map<string, Way[]>();
  const tally = new Map<
    string,
    { label: string; count: number; asks: boolean }
  >();

  for (const [row, { text, nice, asks }] of sentences.entries()) {
    const all = readWords(text);
    const taken = new Set<number>();

    const take = (from: number, to: number, ways?: Way[]) => {
      const part = all.slice(from, to);
      for (let i = from; i < to; i++) taken.add(i);
      const label = text.slice(part[0].start, part[part.length - 1].end);
      const own = part.map(({ key }) => key);
      const id = ways ?? found.get(own.join(" ")) ?? [{ keys: own }];
      if (!ways) found.set(own.join(" "), id);
      const term = terms.get(id);
      if (term) {
        term.count += 1;
        term.nice &&= nice;
      } else {
        terms.set(id, {
          label,
          ways: id,
          count: 1,
          nice,
          said: text,
          place: row * 1e6 + part[0].start,
        });
      }
    };
    const free = (from: number, to: number) => {
      for (let i = from; i < to; i++) if (taken.has(i)) return false;
      return true;
    };

    for (const { way, ways } of byLength) {
      let at = findWay(text, all, way);
      while (at >= 0) {
        const end = at + way.keys.length;
        if (free(at, end)) take(at, end, ways);
        at = findWay(text, all, way, at + 1);
      }
    }

    const takeItems = (start: number, end: number) => {
      for (const [from, to] of listItems(text, start, end)) {
        const item = itemWords(text, from, to);
        if (item.length === 0) continue;
        const at = all.findIndex(({ start }) => start === item[0].start);
        if (
          at >= 0 &&
          free(at, at + item.length) &&
          !item.every(({ key }) => ignored.has(key))
        )
          take(at, at + item.length);
      }
    };
    for (const match of text.matchAll(LISTED)) {
      const list = match[1] ?? match[2];
      const start = match.index + match[0].length - list.length;
      takeItems(start, start + list.replace(LIST_ENDS, "").length);
    }
    /* "Acute care experience". */
    for (const match of text.matchAll(/\b(?:experience|certification)\b/gi)) {
      const end = all.findIndex(({ start }) => start === match.index);
      let from = end;
      while (
        end - from < 3 &&
        from > 0 &&
        !plainWord(all[from - 1]) &&
        letters(all[from - 1].text) &&
        /^\s+$/.test(text.slice(all[from - 1].end, all[from].start))
      )
        from--;
      if (from < end) takeItems(all[from].start, all[end - 1].end);
    }
    /* "Forklift operation", or "Patience, tact and a steady hand". */
    if (asks) {
      const items = [...listItems(text, 0, text.length)];
      if (
        items.every(([from, to]) => readWords(text.slice(from, to)).length <= 3)
      )
        takeItems(0, text.length);
    }

    /* Names: "Epic", "Toast". Not in a title, where every word has a capital. */
    const capital = ({ text }: Word) => /^\p{Lu}/u.test(text);
    const isTitle = all.filter(capital).length * 2 > all.length;
    const isName = (word: Word, i: number) =>
      !taken.has(i) &&
      !plainWord(word) &&
      !ignored.has(word.key) &&
      !NOT_A_SKILL.has(word.text.toLowerCase()) &&
      (oddlySpelled(word.text)
        ? !(isTitle && /^\p{Lu}+$/u.test(word.text) && all.length > 1)
        : asks && !isTitle && i > 0 && capital(word) && word.text.length > 1);
    for (let i = 0; i < all.length; i++) {
      if (!isName(all[i], i)) continue;
      let end = i + 1;
      while (
        end < all.length &&
        end - i < 3 &&
        isName(all[end], end) &&
        /^\s+$/.test(text.slice(all[end - 1].end, all[end].start))
      )
        end++;
      take(i, end);
    }

    all.forEach((word, i) => {
      if (taken.has(i) || plainWord(word) || ignored.has(word.key)) return;
      if (!/^\p{L}{4,}$/u.test(word.text)) return;
      if (NOT_A_SKILL.has(word.text.toLowerCase())) return;
      const seen = tally.get(word.key);
      if (seen) seen.count += 1;
      else
        tally.set(word.key, {
          label: word.text.toLowerCase(),
          count: 1,
          asks,
        });
    });
  }

  return {
    /* Asked for before a bonus, then what the ad says most, then its order. */
    terms: [...terms.values()]
      .sort(
        (a, b) =>
          Number(a.nice) - Number(b.nice) ||
          b.count - a.count ||
          a.place - b.place,
      )
      .map(({ label, ways, count, nice, said }) => ({
        label,
        ways,
        count,
        nice,
        said,
      })),
    words: [...tally]
      .filter(([, { count, asks }]) => count > 1 || asks)
      .sort(([, a], [, b]) => b.count - a.count)
      .map(([key, { label }]) => ({ key, label })),
    checks: sentences
      .map(({ text }) => text)
      .filter((text) => CHECK.test(text)),
    skipped,
  };
}
