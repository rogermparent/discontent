// @vitest-environment node
//
// The resume builder's tools: the functions behind `pnpm resumes` and the MCP
// server, then the MCP surface over an in-memory transport. Every resume here
// is made up, in a folder of its own.

import { mkdtemp, outputJson, readJson, rm } from "fs-extra";
import { tmpdir } from "os";
import { join } from "path";
import { simpleGit } from "simple-git";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { Client } from "@modelcontextprotocol/client";
import { InMemoryTransport } from "@modelcontextprotocol/client";
import { closeCachedEnvironments } from "@discontent/cms/lmdb/environmentCache";

import { toErrorObject } from "@discontent/content-tools/errors";
import type { ContentTarget } from "@discontent/content-tools/target";

import {
  copyResume,
  createResume,
  getResume,
  listResumes,
  reindexResumes,
  updateResume,
} from "../websites/resume-builder/src/controller/curation/resumes";
import type { Resume } from "../websites/resume-builder/src/controller/types";
import {
  createResumeServer,
  TOOL_NAMES,
} from "../websites/resume-builder/src/mcp/registry";

const PHONE = "555-0100";
const EMAIL = "jane@example.com";
const ADDRESS = "1 Example Street";

const JANE = {
  company: "Acme",
  job: "Engineer",
  name: "Jane Doe",
  phone: PHONE,
  email: EMAIL,
  address: ADDRESS,
  website: "janedoe.example",
  skills: ["Welding", "Carpentry"],
  experience: [
    { company: "Old Co", title: "Maker", description: "- Made things" },
  ],
};

let ctx: ContentTarget;

const file = (slug: string) =>
  join(ctx.contentDirectory, "resumes/data", slug, "resume.json");
const stored = (slug: string): Promise<Resume> => readJson(file(slug));

/** What the error says to a caller, for a call that has to fail. */
async function refusal(run: Promise<unknown>) {
  try {
    await run;
  } catch (error) {
    return toErrorObject(error).error;
  }
  throw new Error("It was not refused.");
}

beforeEach(async () => {
  ctx = { contentDirectory: await mkdtemp(join(tmpdir(), "resume-tools-")) };
});

afterEach(async () => {
  await closeCachedEnvironments();
  await rm(ctx.contentDirectory, { recursive: true, force: true });
});

describe("reading", () => {
  it("never shows contact details, and names the ones filled in", async () => {
    await createResume(ctx, { ...JANE, address: "" });
    const read = await getResume(ctx, "acme-engineer");
    expect(read.resume).toMatchObject({
      name: "Jane Doe",
      skills: JANE.skills,
    });
    expect(read.withheld).toEqual(["phone", "email"]);
    expect(JSON.stringify(read)).not.toContain(PHONE);
    expect(JSON.stringify(read)).not.toContain(EMAIL);
  });

  it("doesn't give a contact detail away in the version", async () => {
    /* With all else known, a hash of it is a phone number to be guessed. */
    const versions = new Set<string>();
    for (const phone of [PHONE, "555-0101"]) {
      await createResume(ctx, { ...JANE, phone });
      await outputJson(file("acme-engineer"), {
        ...(await stored("acme-engineer")),
        date: 1,
      });
      versions.add((await getResume(ctx, "acme-engineer")).version);
      await rm(join(ctx.contentDirectory, "resumes"), { recursive: true });
      await closeCachedEnvironments();
    }
    expect(versions.size).toBe(1);
  });

  it("withholds a field it doesn't know, whatever it is", async () => {
    await createResume(ctx, JANE);
    await outputJson(file("acme-engineer"), {
      ...(await stored("acme-engineer")),
      secondPhone: "555-0199",
    });
    const read = await getResume(ctx, "acme-engineer");
    expect(read.withheld).toContain("secondPhone");
    expect(JSON.stringify(read)).not.toContain("555-0199");
  });

  it("lists newest first, with no contact details", async () => {
    await createResume(ctx, JANE);
    await createResume(ctx, { company: "Globex", job: "Welder" });
    const list = await listResumes(ctx);
    expect(list.total).toBe(2);
    expect(list.resumes.map(({ slug }) => slug)).toEqual([
      "globex-welder",
      "acme-engineer",
    ]);
    expect(Object.keys(list.resumes[1]).sort()).toEqual([
      "company",
      "date",
      "job",
      "slug",
    ]);
    expect(await listResumes(ctx, { limit: 1 })).toMatchObject({ more: true });
  });

  it("says so when there are files and no list of them", async () => {
    expect(await listResumes(ctx)).toEqual({
      resumes: [],
      total: 0,
      more: false,
    });
    await outputJson(file("by-hand"), { ...JANE, date: 1 });
    expect((await listResumes(ctx)).note).toMatch(/Reindex/);
    expect(await reindexResumes(ctx)).toEqual({ total: 1 });
    expect(await listResumes(ctx)).toMatchObject({
      resumes: [{ slug: "by-hand" }],
    });
  });

  it("answers not_found for a slug that names nothing or leaves the folder", async () => {
    await outputJson(join(ctx.contentDirectory, "resume.json"), JANE);
    for (const slug of ["nobody", "../..", "..", "a/b", "%2e%2e"]) {
      expect(await refusal(getResume(ctx, slug))).toMatchObject({
        code: "not_found",
      });
    }
  });

  it("doesn't quote a broken file", async () => {
    await createResume(ctx, JANE);
    const { writeFile } = await import("fs-extra");
    await writeFile(file("acme-engineer"), `{"phone": ${PHONE}`);
    const error = await refusal(getResume(ctx, "acme-engineer"));
    expect(error.code).toBe("internal");
    expect(JSON.stringify(error)).not.toContain("555");
  });
});

describe("creating and copying", () => {
  it("refuses a slug that is taken and leaves the first one alone", async () => {
    await createResume(ctx, JANE);
    expect(
      await refusal(createResume(ctx, { company: "Acme", job: "Engineer" })),
    ).toMatchObject({ code: "slug_conflict", slug: "acme-engineer" });
    expect((await stored("acme-engineer")).phone).toBe(PHONE);
  });

  it("copies everything it can't show, and leaves the original as it was", async () => {
    await createResume(ctx, JANE);
    const before = await stored("acme-engineer");
    const copy = await copyResume(ctx, "acme-engineer", {
      company: "Globex",
      job: "Welder",
      skills: ["Welding"],
      website: null,
    });
    expect(copy).toMatchObject({
      slug: "globex-welder",
      path: "/resume/globex-welder",
    });
    expect(JSON.stringify(copy)).not.toContain(PHONE);
    const written = await stored("globex-welder");
    expect(written).toMatchObject({
      phone: PHONE,
      email: EMAIL,
      address: ADDRESS,
      skills: ["Welding"],
      experience: JANE.experience,
    });
    expect(written).not.toHaveProperty("website");
    expect(await stored("acme-engineer")).toEqual(before);
  });

  it("doesn't carry what a copy isn't made of", async () => {
    await createResume(ctx, JANE);
    await outputJson(file("acme-engineer"), {
      ...(await stored("acme-engineer")),
      sentOn: "2026-12-01",
    });
    await copyResume(ctx, "acme-engineer", {
      company: "Globex",
      job: "Welder",
    });
    expect(await stored("globex-welder")).not.toHaveProperty("sentOn");
  });

  it("makes a copy say which job it is for", async () => {
    await createResume(ctx, JANE);
    const error = await refusal(copyResume(ctx, "acme-engineer", {}));
    expect(error.issues?.map(({ path }) => path)).toEqual(["company", "job"]);
  });

  it("refuses a slug with nothing in it to use", async () => {
    expect(
      await refusal(createResume(ctx, { company: "…", job: "—" })),
    ).toMatchObject({ code: "validation" });
  });
});

describe("what a field may hold", () => {
  it("names a misspelled field instead of storing it", async () => {
    const error = await refusal(createResume(ctx, { ...JANE, skils: [] }));
    expect(error.code).toBe("validation");
    expect(JSON.stringify(error.issues)).toContain("skils");
    expect((await listResumes(ctx)).total).toBe(0);
  });

  it.each([
    "javascript:alert(1)",
    " JavaScript:alert(1)",
    "java\nscript:alert(1)",
    "data:text/html,x",
    "file:///etc/passwd",
  ])("refuses %j as a link", async (address) => {
    for (const change of [
      { website: address },
      { github: address },
      { projects: [{ name: "x", url: [address] }] },
    ]) {
      expect(
        await refusal(createResume(ctx, { ...JANE, ...change })),
      ).toMatchObject({ code: "validation" });
    }
  });

  it("takes a bare domain, a port and a full address", async () => {
    await createResume(ctx, {
      ...JANE,
      projects: [
        {
          url: ["janedoe.example", "localhost:3000", "https://a.example/?q=1"],
        },
      ],
    });
  });

  it.each([
    "![x](https://a.example/pixel)",
    '<img alt=">" src="https://a.example/pixel">',
    '<p\nstyle="background: url(https://a.example/pixel)">x</p>',
  ])("refuses a description that would fetch something: %j", async (bad) => {
    for (const change of [
      { experience: [{ description: bad }] },
      { projects: [{ description: bad }] },
    ]) {
      expect(
        await refusal(createResume(ctx, { ...JANE, ...change })),
      ).toMatchObject({ code: "validation" });
    }
  });

  it("takes the angle brackets a programmer types", async () => {
    await createResume(ctx, {
      ...JANE,
      projects: [
        { description: "- `List<String>`, <10 ms, [site](a.example)" },
      ],
    });
  });

  it("refuses text far past any resume", async () => {
    expect(
      await refusal(createResume(ctx, { ...JANE, name: "x".repeat(501) })),
    ).toMatchObject({ code: "validation" });
  });
});

describe("changing", () => {
  beforeEach(async () => {
    await createResume(ctx, JANE);
  });

  it("changes what it is given and keeps the rest, unknown fields included", async () => {
    await outputJson(file("acme-engineer"), {
      ...(await stored("acme-engineer")),
      sentOn: "2026-12-01",
    });
    const before = await stored("acme-engineer");
    await updateResume(ctx, "acme-engineer", {
      job: "Senior engineer",
      website: null,
    });
    const { website: _gone, ...kept } = before;
    expect(await stored("acme-engineer")).toEqual({
      ...kept,
      job: "Senior engineer",
    });
    expect((await listResumes(ctx)).resumes).toMatchObject([
      { slug: "acme-engineer", job: "Senior engineer" },
    ]);
  });

  it("refuses to write over a change made since it was read", async () => {
    const { version } = await getResume(ctx, "acme-engineer");
    await updateResume(ctx, "acme-engineer", { name: "J. Doe" });
    const error = await refusal(
      updateResume(
        ctx,
        "acme-engineer",
        { name: "Someone" },
        { expectVersion: version },
      ),
    );
    expect(error.code).toBe("changed");
    expect(JSON.stringify(error)).not.toContain(PHONE);
    expect((await stored("acme-engineer")).name).toBe("J. Doe");
  });

  it("hands back the version the next change needs", async () => {
    const first = await updateResume(ctx, "acme-engineer", { name: "J. Doe" });
    expect(first.version).toBe((await getResume(ctx, "acme-engineer")).version);
  });

  it("moves to another slug only when asked, and never onto another resume", async () => {
    await createResume(ctx, { company: "Globex", job: "Welder" });
    expect(
      await refusal(
        updateResume(ctx, "acme-engineer", {}, { newSlug: "Globex Welder" }),
      ),
    ).toMatchObject({ code: "slug_conflict", slug: "globex-welder" });
    const moved = await updateResume(
      ctx,
      "acme-engineer",
      {},
      { newSlug: "Jane at Acme" },
    );
    expect(moved.slug).toBe("jane-at-acme");
    expect((await listResumes(ctx)).resumes.map(({ slug }) => slug)).toEqual([
      "globex-welder",
      "jane-at-acme",
    ]);
  });

  it("keeps an address the generator wouldn't make", async () => {
    /* The app's form takes a typed address as it is. */
    await outputJson(file("My_Resume"), await stored("acme-engineer"));
    await reindexResumes(ctx);
    expect(
      await updateResume(ctx, "My_Resume", { name: "J. Doe" }),
    ).toMatchObject({ slug: "My_Resume" });
  });

  it("says so when there is nothing to change", async () => {
    expect(await refusal(updateResume(ctx, "acme-engineer", {}))).toMatchObject(
      { code: "validation" },
    );
  });
});

describe("in a git repository", () => {
  /* An empty identity, so this machine's own can't stand in for one. */
  async function repository(email: string) {
    const git = simpleGit(ctx.contentDirectory);
    await git.init();
    await git.addConfig("user.name", "Test");
    await git.addConfig("user.email", email);
    await git.addConfig("commit.gpgsign", "false");
    return git;
  }

  it("commits each change under the author it was given", async () => {
    const git = await repository("test@example.com");
    ctx.author = { name: "Jane", email: "jane@example.com" };
    await createResume(ctx, JANE);
    await updateResume(ctx, "acme-engineer", { name: "J. Doe" });
    const { all } = await git.log();
    expect(all.map(({ message }) => message)).toEqual([
      "Update resume: acme-engineer",
      "Add new resume: acme-engineer",
    ]);
    expect(all[0].author_name).toBe("Jane");
  });

  it("writes nothing when the change couldn't be committed", async () => {
    await repository("");
    expect(await refusal(createResume(ctx, JANE))).toMatchObject({
      code: "no_git_identity",
    });
    expect((await listResumes(ctx)).total).toBe(0);
    await expect(stored("acme-engineer")).rejects.toThrow();
  });
});

describe("the MCP tools", () => {
  let client: Client;

  beforeEach(async () => {
    const [near, far] = InMemoryTransport.createLinkedPair();
    client = new Client({ name: "resume-tools-test", version: "0" });
    await Promise.all([
      createResumeServer(ctx).connect(far),
      client.connect(near),
    ]);
  });
  afterEach(() => client.close());

  const call = async (name: string, args: Record<string, unknown>) => {
    const result = await client.callTool({ name, arguments: args });
    return {
      isError: result.isError === true,
      text: JSON.stringify(result),
      data: result.structuredContent as Record<string, never>,
    };
  };

  it("offers exactly these, none of which deletes", async () => {
    const { tools } = await client.listTools();
    expect(tools.map(({ name }) => name)).toEqual([...TOOL_NAMES]);
    expect(tools.some(({ name }) => /delete|remove/.test(name))).toBe(false);
    expect(
      tools
        .filter(({ annotations }) => annotations?.readOnlyHint)
        .map(({ name }) => name),
    ).toEqual(["resume_list", "resume_get"]);
    expect(
      tools.find(({ name }) => name === "resume_update")?.annotations,
    ).toMatchObject({ destructiveHint: true });
  });

  it("tailors a resume from start to finish without seeing the contact details", async () => {
    await createResume(ctx, JANE);
    const said: string[] = [];
    const step = async (name: string, args: Record<string, unknown>) => {
      const result = await call(name, args);
      expect(result.isError, result.text).toBe(false);
      said.push(result.text);
      return result.data;
    };
    await step("resume_list", {});
    await step("resume_get", { slug: "acme-engineer" });
    const { slug } = await step("resume_copy", {
      from: "acme-engineer",
      changes: { company: "Globex", job: "Welder" },
    });
    const { version } = await step("resume_get", { slug });
    await step("resume_update", {
      slug,
      patch: { skills: ["Welding"] },
      expectVersion: version,
    });
    await step("resume_reindex", {});
    for (const secret of [PHONE, EMAIL, ADDRESS]) {
      expect(said.join()).not.toContain(secret);
    }
    expect(await stored("globex-welder")).toMatchObject({
      phone: PHONE,
      skills: ["Welding"],
    });
  });

  it("answers a refusal as an error the client can read", async () => {
    const result = await call("resume_get", { slug: "nobody" });
    expect(result).toMatchObject({
      isError: true,
      data: { error: { code: "not_found", slug: "nobody" } },
    });
  });

  it("refuses an argument it doesn't know", async () => {
    await createResume(ctx, JANE);
    const result = await call("resume_get", {
      slug: "acme-engineer",
      includeContact: true,
    });
    expect(result.isError).toBe(true);
    expect(result.text).not.toContain(PHONE);
  });
});
