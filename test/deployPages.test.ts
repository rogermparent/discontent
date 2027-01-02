import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  bakedAddress,
  checkAccount,
  checkBuild,
  createArgs,
  deployArgs,
  loginArgs,
  loginHome,
  readConfig,
  signIn,
  wranglerEnv,
} from "../packages/publish/pagesDeploy.mjs";
import { siteSize, sizeLine } from "../packages/publish/siteSize.mjs";
import { sharePrefetch } from "../websites/recipe-website/export/scripts/share-prefetch.mjs";
import { trimImages } from "../websites/recipe-website/export/scripts/trim-images.mjs";
import { TEST_BUILD_MARKER } from "../websites/recipe-website/editor/src/app/(editor)/(settings)/export/testBuild";

/* The public site on Cloudflare Pages (docs/deploy-export.md). */
let root: string;
let out: string;

function put(file: string, content = "x") {
  const full = path.join(out, file);
  mkdirSync(path.dirname(full), { recursive: true });
  writeFileSync(full, content);
}
const has = (file: string) => existsSync(path.join(out, file));

beforeEach(() => {
  root = mkdtempSync(path.join(tmpdir(), "deploy-pages-"));
  out = path.join(root, "out");
  mkdirSync(out);
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

describe("trimImages", () => {
  const photo = "uploads/recipe/pie/uploads/pie.jpg";

  it("keeps the export's widths and drops the editor's others", () => {
    put(photo);
    put(`image/${photo}/pie-w640q75.webp`);
    put(`image/${photo}/pie-w3840q75.webp`);
    expect(trimImages(out)).toEqual({ kept: 1, removed: 1, originals: 1 });
    expect(has(`image/${photo}/pie-w640q75.webp`)).toBe(true);
    expect(has(`image/${photo}/pie-w3840q75.webp`)).toBe(false);
  });

  it("drops a deleted recipe's photos, folders and all", () => {
    put(photo);
    put("image/uploads/recipe/gone/uploads/a.png/a-w640q75.webp");
    trimImages(out);
    expect(has("image/uploads/recipe/gone")).toBe(false);
  });

  it("keeps every photo of a build with no uploads folder", () => {
    put(`image/${photo}/pie-w640q75.webp`);
    expect(trimImages(out)).toEqual({ kept: 1, removed: 0, originals: 0 });
  });

  it("keeps the widest copy only where a page asks for it", () => {
    for (const slug of ["big pie", "pie"]) {
      const file = `uploads/recipe/${slug}/uploads/pie.jpg`;
      put(file);
      put(`image/${file}/pie-w1200q75.webp`);
      put(`image/${file}/pie-w1920q75.webp`);
    }
    put(
      "recipe/big pie.html",
      '<img srcSet="/image/uploads/recipe/big%20pie/uploads/pie.jpg/pie-w1200q75.webp 1200w, ' +
        '/image/uploads/recipe/big%20pie/uploads/pie.jpg/pie-w1920q75.webp 1920w">',
    );
    trimImages(out);
    const wide = (slug: string) =>
      has(`image/uploads/recipe/${slug}/uploads/pie.jpg/pie-w1920q75.webp`);
    expect([wide("big pie"), wide("pie")]).toEqual([true, false]);
    expect(has(`image/${photo}/pie-w1200q75.webp`)).toBe(true);
  });

  it("leaves out a photo as it was added, unless a page names it", () => {
    const named = "uploads/recipe/soup/uploads/soup.jpg";
    const video = "uploads/recipe/pie/uploads/clip.mp4";
    for (const file of [photo, named]) {
      put(file);
      put(`image/${file}/x-w640q75.webp`);
    }
    put(video);
    put("recipe/soup.txt", `see \\"/${named}\\"`);
    /* Cut in two by Next, a copy's address ends like the photo's own. */
    put(
      "recipe/pie.html",
      '<script>self.__next_f.push([1,"/image"])</script>' +
        `<script>self.__next_f.push([1,"/${photo}/x-w640q75.webp"])</script>`,
    );
    put("recipe/pie.txt", `"/image/${photo}/x-w640q75.webp"`);
    expect(trimImages(out).originals).toBe(1);
    expect([has(photo), has(named), has(video)]).toEqual([false, true, true]);
    /* Run again, it takes nothing more: the copies are all there is now. */
    expect(trimImages(out)).toEqual({ kept: 2, removed: 0, originals: 0 });
  });

  it("refuses a link, so the content's own photos are never touched", () => {
    const content = path.join(root, "transformed-images");
    mkdirSync(content);
    writeFileSync(path.join(content, "a-w3840q75.webp"), "x");
    symlinkSync(content, path.join(out, "image"));
    expect(() => trimImages(out)).toThrow(/is a link/);
    expect(existsSync(path.join(content, "a-w3840q75.webp"))).toBe(true);
  });
});

describe("sharePrefetch", () => {
  const tree = (slug: string, more = "") =>
    `:HL["/a.css","style"]\n` +
    `:HL["/image/${slug}.webp","image",{"imageSizes":"100vw"}]\n${more}` +
    `0:{"s":{"n":"slug","t":"d","k":"${slug}","s":[]},"h":96}\n`;
  const page = (route: string, slug: string, text = tree(slug)) => {
    put(`${route}/${slug}.html`);
    put(`${route}/${slug}/__next._tree.txt`, text);
    put(`${route}/${slug}/__next._index.txt`, "the root layout");
    put(`${route}/${slug}/__next.recipe.$d$slug.__PAGE__.txt`, slug);
  };
  const read = (file: string) => readFileSync(path.join(out, file), "utf8");

  it("keeps one of each for a route, and answers every page with it", () => {
    for (const slug of ["pie", "soup", "caf%C3%A9"]) page("recipe", slug);
    expect(sharePrefetch(out)).toBe(4);
    expect(read("_shared/recipe.tree.txt")).toBe(
      `:HL["/a.css","style"]\n0:{"s":{"n":"slug","t":"d","k":null,"s":[]},"h":96}\n`,
    );
    expect(read("_shared/recipe.layout.txt")).toBe("the root layout");
    expect(has("recipe/pie/__next._tree.txt")).toBe(false);
    expect(has("recipe/pie/__next._index.txt")).toBe(false);
    expect(read("recipe/pie/__next.recipe.$d$slug.__PAGE__.txt")).toBe("pie");
    expect(read("_redirects").split("\n").slice(-3)).toEqual([
      "/recipe/:page/__next._tree.txt /_shared/recipe.tree.txt 200",
      "/recipe/:page/__next._index.txt /_shared/recipe.layout.txt 200",
      "",
    ]);
    /* Once is enough. */
    expect(sharePrefetch(out)).toBe(0);
  });

  it("gives one that differs a rule of its own, before the route's", () => {
    for (const slug of ["pie", "soup", "stew"]) page("recipe", slug);
    page("recipe", "odd", tree("odd", "another line\n"));
    sharePrefetch(out);
    expect(read("_shared/recipe.tree.0.txt")).toContain("another line");
    const rules = read("_redirects").split("\n").slice(2);
    expect(rules[0]).toBe(
      "/recipe/odd/__next._tree.txt /_shared/recipe.tree.0.txt 200",
    );
  });

  it("leaves what it doesn't know as Next wrote it", () => {
    /* Another page's slug, two in one address, and a route of two pages. */
    for (const slug of ["a", "b", "c"]) {
      page("recipe", slug, tree("other"));
      page("tags", slug, tree(slug) + tree(slug));
    }
    for (const slug of ["a", "b"]) page("group", slug);
    sharePrefetch(out);
    for (const route of ["recipe", "tags", "group"]) {
      expect(has(`${route}/a/__next._tree.txt`), route).toBe(true);
    }
    expect(read("_redirects")).not.toContain("tree");
  });
});

describe("siteSize", () => {
  it("counts a build, and how many more recipes fit", () => {
    expect(siteSize(out)).toBeUndefined();
    put("index.html");
    for (const slug of ["pie", "soup"]) {
      put(`recipe/${slug}.html`);
      put(`recipe/${slug}.txt`);
    }
    put("robots.txt");
    /* Six files for two recipes: three each. */
    expect(siteSize(out, { maxFiles: 12 })).toEqual({
      files: 6,
      maxFiles: 12,
      room: 2,
      state: "fine",
    });
    expect(siteSize(out, { maxFiles: 7 })?.state).toBe("near");
    expect(siteSize(out, { maxFiles: 5 })).toMatchObject({
      room: 0,
      state: "over",
    });
    expect(sizeLine(siteSize(out, { maxFiles: 7 }))).toBe(
      "Files: 6 of the 7 Pages takes. Nearly full: room for about 0 more.",
    );
  });
});

describe("checkBuild", () => {
  it("passes a build and counts its files", () => {
    put("index.html");
    put("recipe/pie.html");
    expect(checkBuild(out)).toEqual({ files: 2, problems: [] });
  });

  it("refuses no build and a test build", () => {
    expect(checkBuild(out).problems[0]).toMatch(/holds no build/);
    put("index.html");
    put(TEST_BUILD_MARKER);
    expect(checkBuild(out).problems[0]).toMatch(/is a test build/);
  });

  it("refuses too many files and names one too large", () => {
    put("index.html");
    put("uploads/clip.mp4", "12345");
    const { problems } = checkBuild(out, { maxFiles: 1, maxBytes: 4 });
    expect(problems).toHaveLength(2);
    expect(problems[0]).toMatch(/^uploads\/clip\.mp4 is/);
    expect(problems[1]).toMatch(/^2 files/);
  });
});

describe("the address in a build's pages", () => {
  it("refuses one on this machine, naming a page", () => {
    put("index.html");
    put("recipe/pie.html", '"image":"http://localhost:3000/image/pie.webp"');
    put("recipe/soup.html", "http://[::1]:3000/x http://localhost.example.com");
    put("recipe/stew.html", "http://localhost.example.com");
    const { problems } = checkBuild(out);
    expect(problems).toHaveLength(1);
    expect(problems[0]).toMatch(
      /^recipe\/(pie|soup)\.html and 1 more has an address on this machine/,
    );
  });

  it("passes the site's own, and reads it back", () => {
    put(
      "index.html",
      '<link rel="canonical" href="https://recipes.example.com/"/>',
    );
    expect(checkBuild(out).problems).toEqual([]);
    expect(bakedAddress(out)).toBe("https://recipes.example.com/");
    put("index.html", "<title>Recipes</title>");
    expect(bakedAddress(out)).toBeUndefined();
  });
});

const ID = "0123456789abcdef0123456789abcdef";
/** Cloudflare, answering by path; a path not listed is refused. */
const cloudflare = (answers: Record<string, object>) =>
  (async (url: string) => {
    const body = answers[url.split("/client/v4")[1]];
    return {
      ok: Boolean(body && !("errors" in body)),
      json: async () => ({ success: !("errors" in (body ?? {})), ...body }),
    };
  }) as unknown as typeof fetch;

describe("readConfig", () => {
  const write = (text: string, mode = 0o600) => {
    const file = path.join(root, "pages.env");
    writeFileSync(file, text);
    chmodSync(file, mode);
    return file;
  };

  it("reads the account, the token and the project", () => {
    const file = write(
      `# comment\nCLOUDFLARE_ACCOUNT_ID=${ID}\nCLOUDFLARE_API_TOKEN="t=1"\nCLOUDFLARE_PAGES_PROJECT = site\n`,
    );
    expect(readConfig(file)).toEqual({
      accountId: ID,
      token: "t=1",
      project: "site",
      problems: [],
    });
  });

  it("refuses a missing file, a missing value and a readable file", () => {
    expect(readConfig(path.join(root, "none")).problems[0]).toMatch(/missing/);
    const { problems } = readConfig(
      write("CLOUDFLARE_ACCOUNT_ID=me\nCLOUDFLARE_API_TOKEN=secret\n", 0o644),
    );
    expect(problems.join("\n")).toMatch(/chmod 600/);
    expect(problems.join("\n")).toMatch(/no CLOUDFLARE_PAGES_PROJECT/);
    expect(problems.join("\n")).toMatch(/not an account ID/);
    expect(problems.join("\n")).not.toMatch(/secret/);
  });
});

describe("checkAccount", () => {
  const config = { accountId: "a".repeat(32), token: "t", project: "site" };
  const base = `/accounts/${config.accountId}/pages/projects`;
  it("names the account and the project it found", async () => {
    const result = await checkAccount(
      config,
      cloudflare({
        [base]: { result: [] },
        "/accounts": { result: [{ id: config.accountId, name: "Mine" }] },
        [`${base}/site`]: { result: { subdomain: "site.pages.dev" } },
      }),
    );
    expect(result).toEqual({
      name: "Mine",
      others: 0,
      exists: true,
      address: "site.pages.dev",
      problems: [],
    });
  });

  it("goes on without a project, or a name it may not read", async () => {
    const result = await checkAccount(
      config,
      cloudflare({
        [base]: { result: [] },
        [`${base}/site`]: { errors: [{ code: 8000007 }] },
      }),
    );
    expect(result).toMatchObject({ exists: false, problems: [] });
  });

  it("refuses a token the account doesn't take, or that reaches another", async () => {
    expect((await checkAccount(config, cloudflare({}))).problems[0]).toMatch(
      /refused the token/,
    );
    const wide = cloudflare({
      [base]: { result: [] },
      "/accounts": {
        result: [{ id: config.accountId }, { id: "b".repeat(32) }],
      },
    });
    expect((await checkAccount(config, wide)).problems[0]).toMatch(
      /other accounts/,
    );
  });

  it("counts a sign-in's other accounts, and still needs the named one", async () => {
    const signedIn = { ...config, signedIn: true };
    const result = await checkAccount(
      signedIn,
      cloudflare({
        [base]: { result: [] },
        "/accounts": {
          result: [
            { id: "b".repeat(32), name: "Other" },
            { id: config.accountId, name: "Mine" },
          ],
        },
        [`${base}/site`]: { errors: [{ code: 8000007 }] },
      }),
    );
    expect(result).toMatchObject({ name: "Mine", others: 1, problems: [] });
    expect((await checkAccount(signedIn, cloudflare({}))).problems[0]).toMatch(
      /refused the sign-in/,
    );
  });
});

describe("signIn", () => {
  const zone = "/zones?name=example.com";
  const holds = (id: string) =>
    cloudflare({ [zone]: { result: [{ account: { id } }] } });
  const setUp = (request: typeof fetch) => {
    const file = path.join(root, "deploy", "pages.env");
    const ran: string[] = [];
    const run = (args: string[], { home }: { home: string }) => {
      ran.push(args[0]);
      const config = path.join(home, ".config", ".wrangler", "config");
      mkdirSync(config, { recursive: true });
      writeFileSync(path.join(config, "default.toml"), "");
      return { status: 0 };
    };
    const start = () =>
      signIn(
        { file, domain: "example.com", project: "site" },
        { run, tokenOf: () => "t", request },
      );
    return { file, ran, start };
  };

  it("writes down the account that holds the domain", async () => {
    const { file, ran, start } = setUp(holds(ID));
    expect(await start()).toEqual([]);
    expect(ran).toEqual(["login"]);
    expect(readConfig(file)).toEqual({
      accountId: ID,
      token: undefined,
      project: "site",
      problems: [],
    });
  });

  it("keeps nothing of a sign-in that can't see the domain", async () => {
    const { file, ran, start } = setUp(cloudflare({ [zone]: { result: [] } }));
    expect((await start())[0]).toMatch(/don't hold example\.com/);
    expect(ran).toEqual(["login", "logout"]);
    expect(existsSync(file)).toBe(false);
    expect(existsSync(loginHome(file))).toBe(false);
  });

  it("never changes the account already written down", async () => {
    const { file, start } = setUp(holds("b".repeat(32)));
    mkdirSync(path.dirname(file));
    const text = `CLOUDFLARE_ACCOUNT_ID=${ID}\nCLOUDFLARE_PAGES_PROJECT=site\n`;
    writeFileSync(file, text, { mode: 0o600 });
    expect((await start())[0]).toMatch(/names another account/);
    expect(readFileSync(file, "utf8")).toBe(text);
    expect(readConfig(file).problems[0]).toMatch(/Not signed in/);
  });
});

describe("the deploy", () => {
  it("gives wrangler the file's account and nothing of the machine's", () => {
    const env = wranglerEnv({ accountId: "id", token: "t" }, "/tmp/empty", {
      PATH: "/bin",
      HOME: "/home/me",
      XDG_CONFIG_HOME: "/home/me/.config",
      CLOUDFLARE_API_TOKEN: "other",
      CLOUDFLARE_API_KEY: "other",
      CF_API_TOKEN: "other",
      WRANGLER_HOME: "/home/me/.wrangler",
    });
    expect(env).toEqual({
      PATH: "/bin",
      HOME: "/tmp/empty",
      XDG_CONFIG_HOME: "/tmp/empty/.config",
      WRANGLER_CACHE_DIR: "/tmp/empty/cache",
      WRANGLER_SEND_METRICS: "false",
      CLOUDFLARE_AUTH_USE_KEYRING: "false",
      CLOUDFLARE_ACCOUNT_ID: "id",
      CLOUDFLARE_API_TOKEN: "t",
    });
  });

  it("signs in without opening the browser, for Pages alone", () => {
    expect(loginArgs()).toEqual([
      ...["login", "--browser=false", "--scopes"],
      ...["account:read", "user:read", "zone:read", "pages:write"],
    ]);
  });

  it("makes a Pages project, never a Worker", () => {
    expect(createArgs("site")).toEqual([
      ...["pages", "project", "create", "site"],
      ...["--production-branch", "main", "--force"],
    ]);
  });

  it("is always the production branch of a Pages project", () => {
    const args = deployArgs("/x/out", "site");
    expect(args.slice(0, 7)).toEqual([
      ...["pages", "deploy", "/x/out"],
      ...["--project-name", "site"],
      ...["--branch", "main"],
    ]);
    expect(args).toContain("--force");
  });

  it("never marks Next's prefetch files as JSON", () => {
    const headers = readFileSync(
      path.resolve(
        __dirname,
        "../websites/recipe-website/export/public/_headers",
      ),
      "utf8",
    );
    const json = [
      ...headers.matchAll(/^(\/\S+)\n(?: .*\n)*? {2}Content-Type/gm),
    ];
    expect(json.map((m) => m[1])).toContain("/search/all");
    expect(json.map((m) => m[1]).filter((p) => p.endsWith("*"))).toEqual([
      "/recipes/page/*",
    ]);
  });
});
