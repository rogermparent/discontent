// @vitest-environment node
//
// Nothing of a case or a draft leaves with the articles site. Marked text goes
// in every private place there is, the editor's own Build makes the real site,
// and everything it made and said is searched for the mark.
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createContent } from "@discontent/cms/content/createContent";
import { articleContentConfig } from "../websites/articles/common/controller/articles";
import { buildSite } from "../websites/articles/editor/controller/build";
import {
  addCases,
  caseSchema,
  readCases,
} from "../websites/articles/editor/controller/cases";
import { changeSettings } from "../websites/articles/editor/controller/settings";

const MARK = "zqprivatezq";
const SHOWN = "zqpublishedzq";
const EXPORT = resolve(__dirname, "../websites/articles/export");
/* Beside the site someone may have built, never over it. */
const OUT = join(EXPORT, "test-out");

let folder: string;
let built: { ok: boolean; log: string };

const inEveryField = (mark: string) => ({
  name: `Name ${mark}`,
  subject: `Subject ${mark}`,
  summary: `Summary ${mark}`,
  content: `Text ${mark}\n\n## Heading ${mark}\n\n[link](https://example.org/${mark})`,
});

beforeAll(async () => {
  folder = mkdtempSync(join(tmpdir(), "articles-export-"));
  vi.stubEnv("CONTENT_DIRECTORY", join(folder, "content"));
  vi.stubEnv("SETTINGS_DIRECTORY", join(folder, `private-${MARK}`));
  vi.stubEnv("EXPORT_DIRECTORY", EXPORT);
  vi.stubEnv("ARTICLES_OUT", "test-out");
  vi.stubEnv("AUTH_SECRET", MARK);
  await mkdir(join(folder, "content"));

  const pages = {
    "a-published-one": inEveryField(SHOWN),
    [`a-draft-${MARK}`]: { ...inEveryField(MARK), draft: true },
    /* A page about the site is linked on every page, unless it is a draft. */
    [`about-${MARK}`]: {
      ...inEveryField(MARK),
      subject: undefined,
      draft: true,
    },
  };
  for (const [slug, page] of Object.entries(pages)) {
    await createContent({
      config: articleContentConfig,
      slug,
      data: { ...page, date: Date.UTC(2026, 10, 2) },
    });
  }
  await changeSettings(() => ({
    title: "Lakeside Checks",
    evidence: [{ id: MARK, label: `Kind ${MARK}` }],
    statuses: [{ id: MARK, label: `Status ${MARK}` }],
  }));
  await addCases([
    caseSchema.parse({
      title: `Case ${MARK}`,
      subject: `Subject ${SHOWN}`,
      evidence: [MARK],
      status: MARK,
      corroborate: `Would ${MARK}`,
      looked: `Looked ${MARK}`,
      notes: `Notes ${MARK}`,
      sources: [
        {
          title: `Source ${MARK}`,
          url: `https://example.org/${MARK}`,
          archive: `https://archive.example.org/${MARK}`,
        },
      ],
      /* Tied to what is published, which must not bring it along. */
      article: "a-published-one",
    }),
  ]);
  /* What a build before this one left behind. */
  await mkdir(join(OUT, "article"), { recursive: true });
  await writeFile(join(OUT, "article", "stale.html"), MARK);

  built = await buildSite();
}, 240_000);

afterAll(() => {
  vi.unstubAllEnvs();
  rmSync(folder, { recursive: true, force: true });
  rmSync(OUT, { recursive: true, force: true });
});

const files = () =>
  readdirSync(OUT, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name));

/** The files that have a text in them, or in their own name. */
const having = (text: string) =>
  files().filter(
    (path) =>
      path.slice(OUT.length).includes(text) ||
      readFileSync(path).includes(text),
  );

describe("the articles site's build", () => {
  it("makes the published article's page", () => {
    expect(built.log).toContain("/article/a-published-one");
    expect(built.ok, built.log).toBe(true);
    const found = having(SHOWN).map((path) => path.slice(OUT.length + 1));
    expect(found).toContain("index.html");
    expect(found).toContain("article/a-published-one.html");
  });

  it("has nothing of a case or a draft in any file, or any file's name", async () => {
    /* The search is worth something: there is a case, and many files. */
    expect((await readCases()).cases[0].title).toContain(MARK);
    expect(files().length).toBeGreaterThan(20);
    expect(having(MARK)).toEqual([]);
  });

  it("says nothing of them in its log", () => {
    expect(built.log).not.toContain(MARK);
  });
});
