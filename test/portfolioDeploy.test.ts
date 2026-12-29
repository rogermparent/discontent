// @vitest-environment node
import { spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { siteAddress } from "../packages/publish/siteAddress";
import { takenProject } from "../packages/publish/pagesDeploy.mjs";
import { exportBuildEnv } from "../websites/portfolio/editor/controller/exportEnv";

/*
 * The portfolio's deploy (websites/portfolio/docs/deploy.md): the same one as
 * the recipe site's (deployPages.test.ts), told apart by its settings. These
 * run the sites' real scripts, with `--account` or `--login` so `out/` is not
 * looked at, and every one of them is refused before anything is asked of
 * Cloudflare.
 */
let home: string;
beforeEach(() => {
  home = mkdtempSync(path.join(tmpdir(), "portfolio-deploy-"));
});
afterEach(() => {
  rmSync(home, { recursive: true, force: true });
  vi.unstubAllEnvs();
});

const settingsFile = (folder: string) =>
  path.join(home, ".config", folder, "pages.env");

function writeSettings(folder: string, project: string) {
  const file = settingsFile(folder);
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(
    file,
    `CLOUDFLARE_ACCOUNT_ID=${"a".repeat(32)}\nCLOUDFLARE_API_TOKEN=t\nCLOUDFLARE_PAGES_PROJECT=${project}\n`,
    { mode: 0o600 },
  );
  return file;
}

function deploy(site: "portfolio" | "recipe-website", ...flags: string[]) {
  const exportDirectory = path.resolve(
    __dirname,
    "../websites",
    site,
    "export",
  );
  const { status, stderr } = spawnSync(
    process.execPath,
    ["scripts/deploy-pages.mjs", ...flags],
    {
      cwd: exportDirectory,
      encoding: "utf8",
      env: { PATH: process.env.PATH, HOME: home },
    },
  );
  return { status, stderr };
}

describe("where each site's deploy goes", () => {
  it("never reads the recipe site's settings for the portfolio", () => {
    writeSettings("recipe-deploy", "recipes");
    const { status, stderr } = deploy("portfolio", "--account");
    expect(status).toBe(1);
    expect(stderr).toContain(`${settingsFile("portfolio-deploy")} is missing`);
    expect(stderr).toContain("websites/portfolio/docs/deploy.md");
  });

  it("nor the portfolio's for the recipe site", () => {
    writeSettings("portfolio-deploy", "folio");
    const { status, stderr } = deploy("recipe-website", "--account");
    expect(status).toBe(1);
    expect(stderr).toContain(
      `${settingsFile("recipe-deploy")} is missing. See docs/deploy-export.md.`,
    );
  });

  it("refuses to put the portfolio where the recipe site is", () => {
    writeSettings("recipe-deploy", "recipes");
    writeSettings("portfolio-deploy", "recipes");
    const { status, stderr } = deploy("portfolio", "--account");
    expect(status).toBe(1);
    expect(stderr).toMatch(/project recipes is another site's/);
  });

  it("refuses that name when signing in, before it signs in", () => {
    writeSettings("recipe-deploy", "recipes");
    const { status, stderr } = deploy(
      "portfolio",
      ...["--login", "example.com", "recipes"],
    );
    expect(status).toBe(1);
    expect(stderr).toMatch(/project recipes is another site's/);
    expect(existsSync(path.dirname(settingsFile("portfolio-deploy")))).toBe(
      false,
    );
  });

  it("finds the other site's settings where its variable says", () => {
    const file = writeSettings("elsewhere", "recipes");
    const other = { configName: "none", configEnv: "OTHER_SITE_CONFIG" };
    expect(takenProject("recipes", [other])).toEqual([]);
    vi.stubEnv("OTHER_SITE_CONFIG", file);
    expect(takenProject("recipes", [other])).toHaveLength(1);
    expect(takenProject("folio", [other])).toEqual([]);
  });
});

describe("what the portfolio's Build bakes in", () => {
  it("is the site address, where the export reads it", () => {
    const env = exportBuildEnv({ siteAddress: "https://folio.example.com" });
    expect(env).toEqual({ ROOT_URL: "https://folio.example.com" });
    vi.stubEnv("ROOT_URL", env.ROOT_URL);
    expect(siteAddress()).toBe("https://folio.example.com");
  });

  it("is nothing for a setting that isn't there", () => {
    expect(exportBuildEnv({ contactLinks: [] })).toEqual({});
    expect(
      exportBuildEnv({
        posture: "studio",
        title: "T",
        description: "D",
        statement: "S",
        contactLinks: [{ label: "Mail", url: "mailto:a@example.com" }],
      }),
    ).toEqual({
      SITE_LAYOUT: "studio",
      NEXT_PUBLIC_SITE_TITLE: "T",
      NEXT_PUBLIC_SITE_DESCRIPTION: "D",
      NEXT_PUBLIC_SITE_STATEMENT: "S",
      SITE_CONTACT: '[{"label":"Mail","url":"mailto:a@example.com"}]',
    });
  });
});
