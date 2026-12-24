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
} from "../websites/recipe-website/export/scripts/deploy-pages.mjs";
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
    expect(trimImages(out)).toEqual({ kept: 1, removed: 1 });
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
    expect(trimImages(out)).toEqual({ kept: 1, removed: 0 });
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
