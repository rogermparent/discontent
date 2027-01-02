import { resolve } from "node:path";
import type { Browser } from "@playwright/test";
import { expect, test } from "../support/test";
import { fillSignInForm } from "../support/helpers";
import { expectNoViolations } from "../support/a11y";
import { twoEditors, until, type Pair } from "../support/twoEditors";
import { EDITOR_DIR, workerSlot } from "../support/workers";

/*
 * A workstation and its mirror, as two real servers with a real repository
 * each, and the links between them cut and mended (`support/twoEditors.ts`).
 * What is held here: a change saved on either side reaches the other however
 * the link or the computers come and go, without another save, a restart or a
 * press; and two changes to one recipe are never settled by dropping one.
 *
 * It starts servers of its own on the finished build, so it runs only where
 * there is one.
 */
test.skip(
  !process.env.PLAYWRIGHT_BUILD,
  "Two servers of one folder need a production build.",
);
test.describe.configure({ mode: "serial" });

/** Waits of a second or two where the real ones grow to a quarter of an hour. */
const FAST = {
  RECIPE_TEST_SYNC_RETRY_MS: "500,1000,2000",
  RECIPE_TEST_WAKE_MS: "250",
};

let pair: Pair;
const folder = () =>
  resolve(EDITOR_DIR, "test-workers", `pair-${workerSlot()}`);

test.beforeAll(async () => {
  pair = await twoEditors(folder(), { env: FAST });
});
test.afterAll(async () => {
  await pair?.close();
});
test.beforeEach(async () => {
  await pair.mend();
  await until("both editors in step to begin with", () => pair.inStep());
});

/** How many syncs the workstation's log says stopped on a conflict. */
const conflicts = (said: string) =>
  said.match(/^\[sync\] pi .*: conflict/gm)?.length ?? 0;

async function openSync(browser: Browser, of: "desk" | "mirror") {
  /* A context each: both are on one host, and cookies don't tell ports apart. */
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto(`${pair[of].url}/git`);
  await fillSignInForm(page);
  await expect(page.getByTestId("sync-sentence")).toBeVisible();
  return page;
}

test("a save reaches the other editor, both ways", async () => {
  await pair.desk.create("Plain Soup");
  await until("the mirror has the soup", async () =>
    Boolean(await pair.mirror.recipe("plain-soup")),
  );
  await pair.mirror.create("Plain Bread");
  await until("the workstation has the bread", async () =>
    Boolean(await pair.desk.recipe("plain-bread")),
  );
});

test("saved on the workstation with the link down, it gets there once the link is back", async () => {
  await pair.cut();
  await pair.desk.create("Outage Soup");
  await until("a sync has failed", async () =>
    /^\[sync\] pi .*: unreachable/m.test(await pair.desk.said()),
  );
  await new Promise((done) => setTimeout(done, 3_000));
  expect(await pair.mirror.recipe("outage-soup")).toBeNull();
  await pair.mend();
  await until("the mirror has the soup", async () =>
    Boolean(await pair.mirror.recipe("outage-soup")),
  );
});

test("saved on the mirror with the link down, it gets there once the link is back", async () => {
  await pair.cut();
  await pair.mirror.create("Outage Bread");
  await new Promise((done) => setTimeout(done, 5_000));
  expect(await pair.desk.recipe("outage-bread")).toBeNull();
  await pair.mend();
  await until("the workstation has the bread", async () =>
    Boolean(await pair.desk.recipe("outage-bread")),
  );
});

test("a link that dies in the middle of sending leaves both whole, and is tried again", async () => {
  const before = pair.mirror.head;
  /* Past git's greeting, short of the recipe. */
  pair.links.gitToMirror.cutAfter(700);
  await pair.desk.create("Broken Off Soup");
  await until("the link broke", () => !pair.links.gitToMirror.up);
  await new Promise((done) => setTimeout(done, 2_000));
  expect(pair.mirror.git("status", "--porcelain")).toBe("");
  expect(pair.mirror.git("fsck", "--connectivity-only")).not.toMatch(/missing/);
  expect(pair.mirror.head).toBe(before);
  await pair.mend();
  await until("the mirror has the soup", async () =>
    Boolean(await pair.mirror.recipe("broken-off-soup")),
  );
});

test("waking from sleep asks at once, either side", async () => {
  await pair.desk.sleepFor(3_000, () => pair.mirror.create("Night Bread"));
  await until("the workstation has the bread", async () =>
    Boolean(await pair.desk.recipe("night-bread")),
  );
  expect(await pair.desk.said()).toContain("[instance] woke after");
  await pair.mirror.sleepFor(3_000);
  await until("the mirror noticed", async () =>
    (await pair.mirror.said()).includes("[instance] woke after"),
  );
});

test("an editor restarted in an outage still sends what waited", async () => {
  await pair.cut();
  await pair.mirror.create("Restart Bread");
  await pair.mirror.stop();
  await pair.mirror.start();
  await pair.mend();
  await until("the workstation has the bread", async () =>
    Boolean(await pair.desk.recipe("restart-bread")),
  );
});

test("different recipes saved on both sides in an outage both arrive", async () => {
  await pair.cut();
  await pair.desk.create("Apart Soup");
  await pair.mirror.create("Apart Bread");
  await new Promise((done) => setTimeout(done, 2_000));
  await pair.mend();
  await until("both have both", async () => {
    const all = await Promise.all([
      pair.desk.recipe("apart-bread"),
      pair.mirror.recipe("apart-soup"),
    ]);
    return all.every(Boolean) && pair.inStep();
  });
});

/* Apart in the recipe's file, that is: next to each other, they stop the sync
 * as two changes to one part do. */
test("two parts of one recipe changed apart are both kept", async () => {
  await pair.desk.create("Parts Soup", {
    description: "With onions.",
    ingredients: ["1 onion", "2 carrots", "1 l stock"],
    instructions: ["Chop.", "Simmer."],
  });
  await until("the mirror has the soup", async () =>
    Boolean(await pair.mirror.recipe("parts-soup")),
  );
  await pair.cut();
  await pair.desk.edit("parts-soup", { description: "With leeks." });
  await pair.mirror.edit("parts-soup", {
    instructions: ["Chop.", "Simmer for an hour."],
  });
  await new Promise((done) => setTimeout(done, 2_000));
  await pair.mend();
  await until("both have both parts", async () => {
    const both = await Promise.all([
      pair.desk.recipe("parts-soup"),
      pair.mirror.recipe("parts-soup"),
    ]);
    return both.every(
      (one) =>
        one?.description === "With leeks." &&
        JSON.stringify(one.instructions).includes("Simmer for an hour."),
    );
  });
});

test("the sync page says what waits, since when, and that it goes on trying", async ({
  browser,
}) => {
  await pair.cut();
  await pair.desk.create("Waiting Soup");
  await pair.mirror.create("Waiting Bread");
  for (const [of, other] of [
    ["desk", "Pi"],
    ["mirror", "127.0.0.1"],
  ] as const) {
    const page = await openSync(browser, of);
    await expect(async () => {
      await page.reload();
      await expect(page.getByTestId("sync-sentence")).toHaveText(
        `1 change here is waiting for ${other.toLowerCase()}.`,
        { timeout: 1_000 },
      );
      /* Not while a try is under way, when there is no next one yet. */
      await expect(page.getByTestId("sync-waiting")).toContainText(
        /Waiting since .+ Next try at/,
        { timeout: 1_000 },
      );
    }).toPass({ timeout: 20_000 });
    await expect(page.getByTestId("sync-lede")).toContainText(
      `${other} can't be reached.`,
    );
    await expect(
      page.getByTestId("what-moved").locator('[data-direction="unsent"]'),
    ).toHaveCount(1);
    await expectNoViolations(page);
    await page.context().close();
  }

  await pair.mend();
  await until("both editors in step", () => pair.inStep());
  for (const of of ["desk", "mirror"] as const) {
    const page = await openSync(browser, of);
    await expect(async () => {
      await page.reload();
      await expect(page.getByTestId("sync-sentence")).toHaveText(
        "Everything is in sync.",
        { timeout: 1_000 },
      );
    }).toPass({ timeout: 20_000 });
    await expect(page.getByTestId("sync-waiting")).toHaveCount(0);
    await page.context().close();
  }
});

/* Last: each leaves a conflict that stands until a person settles it. */
test("one recipe changed on both sides in an outage stops for a person, and neither change is lost", async () => {
  await pair.cut();
  await pair.desk.edit("plain-soup", { description: "With leeks." });
  await pair.mirror.edit("plain-soup", { description: "With barley." });
  const [desk, mirror] = [pair.desk.head, pair.mirror.head];
  await new Promise((done) => setTimeout(done, 2_000));
  await pair.mend();
  await until(
    "the sync stops on the conflict",
    async () => conflicts(await pair.desk.said()) > 0,
  );
  await new Promise((done) => setTimeout(done, 4_000));
  expect(pair.desk.head).toBe(desk);
  expect(pair.mirror.head).toBe(mirror);
  expect(pair.desk.git("status", "--porcelain")).toBe("");
  expect((await pair.desk.recipe("plain-soup"))?.description).toBe(
    "With leeks.",
  );
  expect((await pair.mirror.recipe("plain-soup"))?.description).toBe(
    "With barley.",
  );

  /* A person keeps the mirror's; that goes across like any other save. */
  pair.desk.git("merge", "-X", "theirs", "pi/main", "-m", "Keep the barley");
  await until("both have the one that was kept", async () => {
    const both = await Promise.all([
      pair.desk.recipe("plain-soup"),
      pair.mirror.recipe("plain-soup"),
    ]);
    return both.every((one) => one?.description === "With barley.");
  });
});

test("deleted on one side and changed on the other, it stops for a person too", async () => {
  await pair.cut();
  const before = conflicts(await pair.desk.said());
  await pair.desk.remove("plain-bread");
  await pair.mirror.edit("plain-bread", { description: "Now with seeds." });
  const [desk, mirror] = [pair.desk.head, pair.mirror.head];
  await pair.mend();
  await until(
    "the sync stops on the conflict",
    async () => conflicts(await pair.desk.said()) > before,
  );
  expect(pair.desk.head).toBe(desk);
  expect(pair.mirror.head).toBe(mirror);
  expect((await pair.mirror.recipe("plain-bread"))?.description).toBe(
    "Now with seeds.",
  );
});
