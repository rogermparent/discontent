/**
 * A made-up site to look at or test with: `pnpm example <folder>` writes its
 * articles to `<folder>/content` and its private folder to `<folder>/private`,
 * with somebody who can sign in (ada@example.com, "correct horse battery").
 */
import { mkdir, readdir, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { hashPassword } from "@discontent/auth/password";
import { createContent } from "@discontent/cms/content/createContent";
import {
  articleContentConfig,
  type Article,
} from "articles-website-common/controller/articles";
import { addCases, caseSchema } from "../controller/cases";
import { changeSettings } from "../controller/settings";

const DAY = 86_400_000;
const NEWEST = Date.UTC(2026, 10, 20);

const ARTICLES: Record<string, Omit<Article, "date">> = {
  "the-lighthouse-was-moved": {
    name: "Was the Gull Point lighthouse really moved?",
    subject: "Buildings",
    summary: "Yes: 40 meters inland, on rails, in 1931.",
    content: `The story says the whole lighthouse was rolled inland in one night. The move is real. The one night isn't.

## What is known

The harbor office's yearbook records the move, with its cost and the length of the rails.

## What isn't

No record from the time says how long it took. The first mention of a single night is a postcard from 1958.`,
  },
  "the-longest-pier": {
    name: "Is Farrow Pier the longest on the lake?",
    subject: "Buildings",
    summary: "It was until 1974. Two are longer now.",
    content: `The sign at its gate still says so.

## The measurements

The lake's own survey lists three piers over 300 meters. Farrow Pier is the third.`,
  },
  "the-frozen-race": {
    name: "Did the ferry race ever run on ice?",
    subject: "Boats",
    summary: "Once, in February 1956, and nobody finished.",
    content: `Two newspapers covered it on the day.

## The day itself

Both name the same four boats. They disagree about who turned back first.`,
  },
  corrections: {
    name: "Corrections",
    content: "When an article here is wrong, it is put right and listed here.",
  },
  "the-singing-bridge": {
    name: "Does the old bridge sing in the wind?",
    subject: "Buildings",
    summary: "Still being checked.",
    content: "Two people have recorded it. Neither recording has a date.",
    draft: true,
  },
};

const source = (title: string, path: string, archived = true) => ({
  title,
  url: `https://example.org/${path}`,
  archive: archived ? `https://archive.example.org/2026/${path}` : "",
});

const CASES = [
  {
    title: "The lighthouse move of 1931",
    subject: "Buildings",
    evidence: ["own-words", "decided"],
    status: "article",
    sources: [
      source("Harbor office yearbook, 1931", "yearbook-1931"),
      source("Council minutes, 4 May 1931", "minutes-1931"),
    ],
    notes: "The yearbook gives the cost, and the minutes the vote.",
    article: "the-lighthouse-was-moved",
  },
  {
    title: "Farrow Pier's length",
    subject: "Buildings",
    evidence: ["reported"],
    status: "article",
    sources: [source("The lake survey's list of piers", "survey-piers")],
    article: "the-longest-pier",
  },
  {
    title: "The ferry race on ice",
    subject: "Boats",
    evidence: ["reported"],
    status: "article",
    sources: [
      source("Lake Post, 12 February 1956", "lake-post-1956"),
      source("Shore News, 12 February 1956", "shore-news-1956", false),
    ],
    article: "the-frozen-race",
  },
  {
    title: "The bridge that sings",
    subject: "Buildings",
    evidence: ["own-words"],
    status: "needs-corroboration",
    corroborate:
      "A dated recording, or the bridge engineer's log for a windy week.",
    looked: "The engineer's office (closed), and the town's sound archive.",
    sources: [source("A walker's recording", "bridge-recording", false)],
    article: "the-singing-bridge",
  },
  {
    title: "A captain says the old ferry is still on the lake bed",
    subject: "Boats",
    evidence: ["own-words"],
    status: "needs-corroboration",
    corroborate: "The survey's sonar map of the north bay, or a diver's log.",
    looked: "The survey's public maps, which stop short of the bay.",
    sources: [source("The captain's interview", "captain-interview")],
    notes: "The captain gives a depth, 31 meters, that a map could settle.",
  },
  {
    title: "The baker who won the 1962 regatta",
    subject: "Boats",
    evidence: ["own-words"],
    status: "needs-corroboration",
    corroborate: "The regatta's list of winners. The club has 1960 to 1965.",
    looked: "The newspaper's sports pages for that summer: no names.",
    sources: [source("The baker's own memoir", "baker-memoir")],
  },
  {
    title: "Whose oven the harvest loaf came from",
    subject: "Food",
    evidence: ["own-words", "reported"],
    status: "reserve",
    sources: [
      source("The mill's newsletter", "mill-newsletter"),
      source("Lake Post, 3 September 1988", "lake-post-1988"),
    ],
  },
  {
    title: "The market's first tomato stall",
    subject: "Food",
    evidence: ["decided"],
    status: "reserve",
    sources: [source("The stall licence of 1921", "licence-1921")],
  },
];

export async function writeExample() {
  await changeSettings(() => ({
    title: "Lakeside Checks",
    description:
      "Stories people tell about the lake, and what the record says.",
  }));
  let day = 0;
  for (const [slug, article] of Object.entries(ARTICLES)) {
    await createContent({
      config: articleContentConfig,
      slug,
      data: { ...article, date: NEWEST - DAY * 9 * day++ },
    });
  }
  /* The last is the newest, so the ones that need something come first. */
  await addCases(CASES.map((one) => caseSchema.parse(one)).reverse());
}

async function main() {
  const folder = resolve(process.argv[2] || "test-site");
  if ((await readdir(folder).catch(() => [])).length > 0) {
    throw new Error(`${folder} has something in it already.`);
  }
  process.env.CONTENT_DIRECTORY = join(folder, "content");
  process.env.SETTINGS_DIRECTORY = join(folder, "private");
  await mkdir(process.env.CONTENT_DIRECTORY, { recursive: true });
  await writeExample();
  const users = join(process.env.SETTINGS_DIRECTORY, "users");
  await mkdir(users);
  await writeFile(
    join(users, "ada@example.com"),
    JSON.stringify({
      email: "ada@example.com",
      password: await hashPassword("correct horse battery"),
    }),
  );
  console.log(`An example site is in ${folder}.`);
}

if (process.argv[1]?.endsWith("example.ts")) void main();
