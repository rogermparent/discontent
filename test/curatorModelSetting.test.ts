import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  readCuratorModelSetting,
  writeCuratorModelSetting,
} from "../websites/recipe-website/editor/controller/llm/curatorModelSetting";
import { curatorSetup } from "../websites/recipe-website/editor/controller/agent/curator";
import { whoAnswers } from "../websites/recipe-website/editor/src/curator/whoIsSet";

/*
 * Settings › Tools › "Who answers the curator": saved in the editor's own
 * settings, checked when written, and never swapped for another model when
 * the one saved is gone.
 */
let dir: string;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "curator-model-"));
  vi.stubEnv("SETTINGS_DIRECTORY", dir);
});
afterEach(async () => {
  vi.unstubAllEnvs();
  await rm(dir, { recursive: true, force: true });
});

const env = (claude: boolean) =>
  ({
    RECIPE_LLM_URL: "http://127.0.0.1:1",
    ...(claude ? { RECIPE_LLM_CLAUDE_API_KEY: "test-key" } : {}),
  }) as unknown as NodeJS.ProcessEnv;
const both = () => curatorSetup(env(true))!;
const localOnly = () => curatorSetup(env(false))!;

describe("who answers the curator", () => {
  it("is Claude with the newer web tools where it is set up, unsaved", async () => {
    expect(await readCuratorModelSetting()).toBeUndefined();
    const now = whoAnswers(both(), undefined);
    expect(now.option?.id).toBe("claude");
    expect(now.newerWebTools).toBe(true);
    expect(whoAnswers(localOnly(), undefined).option?.id).toBe("local");
  });

  it("is kept in the editor's settings, for every device", async () => {
    await writeCuratorModelSetting(
      { model: "local", newerWebTools: false },
      both(),
    );
    expect(
      JSON.parse(await readFile(join(dir, "settings.json"), "utf8")),
    ).toMatchObject({ curatorModel: "local", curatorNewerWebTools: false });
    const saved = await readCuratorModelSetting();
    expect(whoAnswers(both(), saved).option?.id).toBe("local");
  });

  it("says a model that has gone, and names no other", async () => {
    await writeCuratorModelSetting(
      { model: "claude", newerWebTools: true },
      both(),
    );
    const now = whoAnswers(localOnly(), await readCuratorModelSetting());
    expect(now.option).toBeUndefined();
    expect(now.problem).toContain("Claude isn't set up on this editor");
  });

  it("takes only a model this editor has", async () => {
    await expect(
      writeCuratorModelSetting(
        { model: "claude", newerWebTools: true },
        localOnly(),
      ),
    ).rejects.toThrow("Claude is not set up on this editor");
    await expect(
      writeCuratorModelSetting({ model: "gpt", newerWebTools: true }, both()),
    ).rejects.toThrow();
    expect(await readCuratorModelSetting()).toBeUndefined();
  });
});
