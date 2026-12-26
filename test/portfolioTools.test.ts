// @vitest-environment node
//
// The portfolio's tools: what each one writes, over the MCP server's own
// transport, then the command line and the server as processes. Everything
// here is made up, in folders of its own.

import { execa } from "execa";
import {
  mkdir,
  mkdtemp,
  outputFile,
  outputJson,
  pathExists,
  readJson,
  readdir,
  rm,
} from "fs-extra";
import { tmpdir } from "os";
import { dirname, join } from "path";
import sharp from "sharp";
import { simpleGit } from "simple-git";
import { fileURLToPath } from "url";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { Client, InMemoryTransport } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import { closeCachedEnvironments } from "@discontent/cms/lmdb/environmentCache";

import { portfolioTarget } from "../websites/portfolio/editor/cli/target";
import { createPortfolioServer } from "../websites/portfolio/editor/mcp/local";
import { TOOL_NAMES } from "../websites/portfolio/editor/mcp/registry";

const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const TIMEOUT = 60_000;

let root: string;
let content: string;
let settings: string;
let client: Client;

interface Answer {
  isError: boolean;
  text: string;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  data: any;
}
async function call(name: string, input: object = {}): Promise<Answer> {
  const result = await client.callTool({
    name,
    arguments: input as Record<string, unknown>,
  });
  return {
    isError: result.isError === true,
    text: JSON.stringify(result.content),
    data: result.structuredContent,
  };
}
/** The answer of a call that has to work. */
async function ok(name: string, input?: object) {
  const answer = await call(name, input);
  expect(answer.isError, answer.text).toBe(false);
  return answer.data;
}
/** The error code of a call that has to be refused by the tool itself. */
async function refused(name: string, input: object) {
  const answer = await call(name, input);
  expect(answer.isError, answer.text).toBe(true);
  return answer.data?.error;
}

const uploads = (slug: string) =>
  join(content, "uploads/project", slug, "uploads");

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "portfolio-tools-"));
  content = join(root, "content");
  settings = join(root, "settings");
  await mkdir(content);
  vi.stubEnv("SETTINGS_DIRECTORY", undefined);
  const [near, far] = InMemoryTransport.createLinkedPair();
  client = new Client({ name: "portfolio-tools-test", version: "0" });
  await Promise.all([
    createPortfolioServer({
      contentDirectory: content,
      settingsDirectory: settings,
    }).connect(far),
    client.connect(near),
  ]);
});

afterEach(async () => {
  await client.close();
  await closeCachedEnvironments();
  vi.unstubAllEnvs();
  await rm(root, { recursive: true, force: true });
});

describe("the tools", () => {
  it("are exactly these, with none that deletes, builds or publishes", async () => {
    const { tools } = await client.listTools();
    expect(tools.map(({ name }) => name)).toEqual([...TOOL_NAMES]);
    for (const { name, annotations } of tools) {
      expect(name).not.toMatch(/delete|remove|build|export|publish|deploy/);
      expect(annotations?.readOnlyHint, name).toBe(/_(list|get)$/.test(name));
    }
  });
});

describe("projects", () => {
  const ALPHA = {
    name: "Alpha",
    date: "2026-03-01",
    summary: "The first one.",
    content: "# Alpha",
    tags: ["tools"],
    links: [{ label: "Code", url: "https://example.com/alpha" }],
  };

  it("adds, lists newest first, reads and changes one", async () => {
    await ok("project_create", { project: ALPHA });
    await ok("project_create", {
      project: { name: "Older", date: "2020-01-01" },
    });
    const { items } = await ok("project_list");
    expect(items).toMatchObject([
      { slug: "alpha", date: "2026-03-01", tags: ["tools"] },
      { slug: "older", date: "2020-01-01" },
    ]);

    const { version, item, withheld } = await ok("project_get", {
      slug: "alpha",
    });
    const { date: _date, ...rest } = ALPHA;
    expect(item).toEqual(rest);
    expect(withheld).toEqual([]);

    await ok("project_update", {
      slug: "alpha",
      patch: { status: "shipped", summary: null, date: "2019-05-05" },
      expectVersion: version,
    });
    const file = await readJson(
      join(content, "projects/data/alpha/project.json"),
    );
    expect(file).toEqual({
      ...rest,
      summary: undefined,
      status: "shipped",
      date: Date.UTC(2019, 4, 5),
    });
    const after = await ok("project_list");
    expect(after.items.map(({ slug }: { slug: string }) => slug)).toEqual([
      "older",
      "alpha",
    ]);
  });

  it("refuses a change made over somebody else's", async () => {
    await ok("project_create", { project: ALPHA });
    const { version } = await ok("project_get", { slug: "alpha" });
    await ok("project_update", { slug: "alpha", patch: { role: "Design" } });
    expect(
      await refused("project_update", {
        slug: "alpha",
        patch: { role: "Other" },
        expectVersion: version,
      }),
    ).toMatchObject({ code: "changed" });
  });

  it.each([
    { url: "javascript:alert(1)" },
    { url: "example.com" },
    { url: "mailto:a@example.com" },
  ])("refuses $url as a project's link", async ({ url }) => {
    const answer = await call("project_create", {
      project: { ...ALPHA, links: [{ label: "x", url }] },
    });
    expect(answer.isError).toBe(true);
    expect((await ok("project_list")).total).toBe(0);
  });

  it.each([
    "![x](https://a.example/pixel)",
    "![x][r]\n\n[r]: https://a.example/pixel",
    "![x](//a.example/pixel)",
    "![x](/\\/a.example/pixel)",
    '<img src="https://a.example/pixel">',
    "- one\n  - <img src=https://a.example/pixel>",
    "| a |\n| - |\n| ![x](https://a.example/pixel) |",
    "> ![x](https://a.example/pixel)",
    "[![x](https://a.example/pixel)](/about)",
    '<details><summary>x</summary><p style="background:url(//a.example)">y</p></details>',
    '<div style="position:fixed"><form action="https://a.example"><input></form></div>',
    '<svg><image href="https://a.example/pixel" /></svg>',
    "<div>\n\n![x](https://a.example/pixel)\n\n</div>",
    "<!--<img src=https://a.example/pixel>",
    "x[^1]\n\n[^1]: <<image href=https://a.example/pixel />",
    "<script><!--</script><video poster=https://a.example/pixel>",
  ])(
    "refuses a case study that fetches or covers something: %j",
    async (bad) => {
      for (const [tool, input] of [
        ["project_create", { project: { ...ALPHA, content: bad } }],
        ["page_create", { page: { name: "A", content: bad } }],
      ] as const) {
        const answer = await call(tool, input);
        expect(answer.isError, answer.text).toBe(true);
      }
    },
  );

  it("takes this site's pictures, plain HTML and samples of code", async () => {
    await ok("project_create", {
      project: {
        ...ALPHA,
        content: [
          "![A chart](/uploads/project/alpha/uploads/chart.png)",
          "Press <kbd>K</kbd>, a `List<String>` or `<img src=x>`.",
          '```html\n<img src="https://a.example/x.png">\n```',
          "[A link](https://a.example/?q=1)",
          "| a | b |\n| :- | -: |\n| 1 | 2 |",
          "3. three\n4. four",
          "- [x] done",
          "Noted.[^1]\n\n[^1]: Here.",
        ].join("\n\n"),
      },
    });
  });

  it("refuses a day that isn't one, and a field it doesn't know", async () => {
    for (const bad of [{ date: "2026-02-30" }, { image: "x.png" }]) {
      const answer = await call("project_create", {
        project: { ...ALPHA, ...bad },
      });
      expect(answer.isError).toBe(true);
    }
  });
});

describe("a project's picture", () => {
  const picture = async (name: string, colour = "red") => {
    const file = join(root, name);
    await sharp({
      create: { width: 8, height: 4, channels: 3, background: colour },
    })
      /* Taken in Null Island, with the camera on its side. */
      .withExif({
        IFD0: { Make: "SecretCamera" },
        IFD3: { GPSLatitudeRef: "N", GPSLatitude: "0/1 0/1 0/1" },
      })
      .withMetadata({ orientation: 6 })
      .toFile(file);
    return file;
  };

  beforeEach(() => ok("project_create", { project: { name: "Alpha" } }));

  it("is copied in, turned upright, without where it was taken", async () => {
    const file = await picture("My photo (1).jpg");
    expect((await sharp(file).metadata()).exif).toBeDefined();

    const { image } = await ok("project_set_image", { slug: "alpha", file });
    expect(image).toBe("My-photo-1.jpg");
    const stored = await sharp(join(uploads("alpha"), image)).metadata();
    expect(stored).toMatchObject({ format: "jpeg", width: 4, height: 8 });
    expect(stored.exif).toBeUndefined();
  });

  it("replaces the one before it, survives other changes, and comes off", async () => {
    await ok("project_set_image", {
      slug: "alpha",
      file: await picture("one.png"),
    });
    await ok("project_set_image", {
      slug: "alpha",
      file: await picture("two.png", "blue"),
    });
    expect(await readdir(uploads("alpha"))).toEqual(["two.png"]);
    await ok("project_update", { slug: "alpha", patch: { role: "Design" } });
    expect((await ok("project_get", { slug: "alpha" })).item.image).toBe(
      "two.png",
    );
    await ok("project_set_image", { slug: "alpha", file: null });
    expect(await readdir(uploads("alpha"))).toEqual([]);
    expect(
      (await ok("project_get", { slug: "alpha" })).item.image,
    ).toBeUndefined();
  });

  it("is refused when the file is something else, whatever it is called", async () => {
    await outputFile(join(root, "key.png"), "-----BEGIN PRIVATE KEY-----");
    await outputFile(
      join(root, "drawing.png"),
      '<svg xmlns="http://www.w3.org/2000/svg" width="9" height="9"><script>1</script></svg>',
    );
    for (const name of ["key.png", "drawing.png", "nothing.png", "."]) {
      const error = await refused("project_set_image", {
        slug: "alpha",
        file: join(root, name),
      });
      expect(error.code).toBe("validation");
      expect(JSON.stringify(error)).not.toContain("PRIVATE");
    }
    expect(await readdir(uploads("alpha")).catch(() => [])).toEqual([]);
  });
});

describe("pages, the menu and the site's details", () => {
  it("adds a page and changes it", async () => {
    const { slug, path } = await ok("page_create", {
      page: { name: "About", content: "Hello." },
    });
    expect({ slug, path }).toEqual({ slug: "about", path: "/about" });
    await ok("page_update", { slug, patch: { content: "Hello again." } });
    expect((await ok("page_get", { slug })).item).toEqual({
      name: "About",
      content: "Hello again.",
    });
    expect((await ok("page_list")).items).toMatchObject([{ slug: "about" }]);
  });

  it("changes the menu, keeping items under items", async () => {
    const before = await ok("menu_get");
    expect(before.items).toEqual([]);
    const items = [
      {
        name: "Talks",
        href: "/talks",
        children: [{ name: "2026", href: "/talks#2026" }],
      },
    ];
    const { version } = await ok("menu_set", {
      items,
      expectVersion: before.version,
    });
    expect(await ok("menu_get")).toEqual({ items, version });
    expect(
      await refused("menu_set", { items: [], expectVersion: before.version }),
    ).toMatchObject({ code: "changed" });
    const bad = await call("menu_set", {
      items: [{ name: "x", href: "javascript:alert(1)" }],
    });
    expect(bad.isError).toBe(true);
  });

  it("changes the site's details and leaves the theme, unseen, alone", async () => {
    const theme = { accentHue: 12 };
    await outputJson(join(settings, "settings.json"), {
      title: "Old",
      statement: "Gone soon",
      theme,
      presets: [],
    });
    const site = await ok("site_set", {
      patch: {
        title: "New",
        statement: null,
        posture: "studio",
        contactLinks: [{ label: "Mail", url: "mailto:a@example.com" }],
      },
    });
    expect(await ok("site_get")).toEqual(site);
    expect(site).not.toHaveProperty("theme");
    expect(await readJson(join(settings, "settings.json"))).toEqual({
      title: "New",
      posture: "studio",
      contactLinks: [{ label: "Mail", url: "mailto:a@example.com" }],
      theme,
      presets: [],
    });
  });

  it("commits each change to the content folder", async () => {
    const git = simpleGit(content);
    await git.init();
    await git.addConfig("user.name", "Test");
    await git.addConfig("user.email", "test@example.com");
    await ok("project_create", { project: { name: "Alpha" } });
    await ok("page_create", { page: { name: "About", content: "" } });
    await ok("menu_set", { items: [{ name: "Talks", href: "/talks" }] });
    expect((await git.log()).all.map(({ message }) => message)).toEqual([
      "Update menu: header",
      "Add new page: about",
      "Add new project: alpha",
    ]);

    /* The details aren't in that folder, so its history gets a copy, of what
     * was edited by hand before too, and never in the app's own folder. */
    vi.stubEnv("CONTENT_DIRECTORY", join(root, "elsewhere"));
    await outputJson(join(settings, "settings.json"), { title: "By hand" });
    await ok("site_set", { patch: { title: "By a tool" } });
    const titles = await Promise.all(
      ["HEAD^", "HEAD"].map(async (at) =>
        JSON.parse(await git.show(`${at}:site/details.json`)),
      ),
    );
    expect(titles).toEqual([{ title: "By hand" }, { title: "By a tool" }]);
    expect((await git.log()).latest?.message).toBe("Update site details");
    expect(await pathExists(join(root, "elsewhere"))).toBe(false);
  });
});

describe("which folders", () => {
  const app = () => join(root, "app");
  beforeEach(() => mkdir(join(app(), "content"), { recursive: true }));

  it("uses the app's own, both of them", () => {
    expect(portfolioTarget({}, {}, app())).toMatchObject({
      contentDirectory: join(app(), "content"),
      settingsDirectory: join(app(), "settings"),
    });
  });

  it("never pairs another content folder with the app's own details", () => {
    const named = { PORTFOLIO_CONTENT_DIRECTORY: content };
    expect(portfolioTarget({}, named, app()).settingsDirectory).toBeUndefined();
    expect(
      portfolioTarget(
        {},
        { ...named, PORTFOLIO_SETTINGS_DIRECTORY: settings },
        app(),
      ).settingsDirectory,
    ).toBe(settings);
  });
});

describe("as processes", () => {
  const portfolio = (args: string[], input?: string) =>
    execa("pnpm", ["--silent", "portfolio", ...args], {
      cwd: REPO_ROOT,
      env: { PORTFOLIO_CONTENT_DIRECTORY: content, INIT_CWD: root },
      input,
      reject: false,
    });

  it(
    "runs a tool from the terminal, however its input comes",
    async () => {
      const typed = await portfolio([
        "project_create",
        '{"project": {"name": "Alpha"}}',
      ]);
      expect(typed.exitCode, typed.stderr).toBe(0);
      await portfolio(
        ["page_create", "-"],
        '{"page":{"name":"A","content":""}}',
      );
      const [projects, help, unknown, site, wrong] = await Promise.all([
        portfolio(["project_list"]),
        portfolio(["help", "project_create"]),
        portfolio(["project_delete", '{"slug":"alpha"}']),
        portfolio(["site_set", '{"patch":{"title":"x"}}']),
        portfolio(["project_get", '{"slg":"alpha"}']),
      ]);
      expect(JSON.parse(projects.stdout).total).toBe(1);
      expect(JSON.parse(help.stdout).input.properties).toHaveProperty(
        "project",
      );
      expect(unknown).toMatchObject({ exitCode: 2, stdout: "" });
      expect(site).toMatchObject({ exitCode: 2, stdout: "" });
      expect(wrong).toMatchObject({ exitCode: 1, stdout: "" });
    },
    TIMEOUT,
  );

  it(
    "serves the tools over stdio, with only the protocol on stdout",
    async () => {
      const stdio = new Client({ name: "portfolio-stdio-test", version: "0" });
      await stdio.connect(
        new StdioClientTransport({
          command: "pnpm",
          args: ["--silent", "--filter", "portfolio-website-editor", "mcp"],
          cwd: REPO_ROOT,
          env: {
            PATH: process.env.PATH ?? "",
            HOME: process.env.HOME ?? "",
            PORTFOLIO_CONTENT_DIRECTORY: content,
          },
          stderr: "pipe",
        }),
      );
      try {
        const { tools } = await stdio.listTools();
        expect(tools.map(({ name }) => name)).toEqual([...TOOL_NAMES]);
        const made = await stdio.callTool({
          name: "page_create",
          arguments: { page: { name: "About", content: "Hi" } },
        });
        expect(made.structuredContent).toMatchObject({ slug: "about" });
      } finally {
        await stdio.close();
      }
    },
    TIMEOUT,
  );
});
