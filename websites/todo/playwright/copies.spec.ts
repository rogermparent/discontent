import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

const MAYA = "http://localhost:3015";
const LEO = "http://localhost:3016";

const row = (page: Page, title: string) =>
  page
    .getByTestId("todo")
    .filter({ has: page.getByRole("checkbox", { name: title, exact: true }) });
const box = (page: Page, title: string) =>
  row(page, title).getByRole("checkbox");
const strip = (page: Page) => page.getByLabel("Go back in time");
const moment = (page: Page) => page.getByTestId("moment");

/** Open a list from the front page, once the page answers to a tap. */
async function openList(page: Page, app: string, name: string) {
  await page.goto(app);
  await page.getByRole("link", { name: new RegExp(`^${name}`) }).click();
  await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();
  await expect(page.getByTestId("copy-bar")).toContainText("In sync");
}

/** Back a save at a time, as with a thumb, until the page says so. */
async function rewindTo(page: Page, words: string | RegExp) {
  await strip(page).focus();
  const count = Number(await strip(page).getAttribute("max"));
  for (let step = 0; step < count; step++) {
    await page.keyboard.press("ArrowLeft");
    if ((await moment(page).textContent())?.match(words)) return;
  }
  throw new Error(`Nothing on the way back said ${words}.`);
}

test("a tick on one copy shows on the other, with whose it was", async ({
  page,
  context,
}) => {
  const leo = await context.newPage();
  await openList(page, MAYA, "Cabin weekend");
  await openList(leo, LEO, "Cabin weekend");

  await box(page, "Rain jackets").click();
  await expect(box(page, "Rain jackets")).toBeChecked();
  await leo.bringToFront();
  await expect(box(leo, "Rain jackets")).toBeChecked();
  await expect(row(leo, "Rain jackets")).toContainText("Maya");
  await expect(moment(leo)).toContainText("Maya ticked “Rain jackets”");
});

test("rewind shows the list as it was, and puts back what is gone", async ({
  page,
}) => {
  await openList(page, MAYA, "Cabin weekend");
  await expect(row(page, "Download some music")).toHaveCount(0);

  /* All the way back by dragging: the list had only just been started. */
  const bar = page.getByTestId("rewind-strip");
  const { x, y, width, height } = (await bar.boundingBox())!;
  await page.mouse.move(x + width - 24, y + height / 2);
  await page.mouse.down();
  await page.mouse.move(x + 5, y + height / 2, { steps: 12 });
  await page.mouse.up();
  await expect(page.getByText("Nothing on it then.")).toBeVisible();
  await expect(moment(page)).toContainText("started the list");
  await page.getByRole("button", { name: "Back to now" }).click();
  await expect(page.getByLabel("Add a todo")).toBeVisible();

  await rewindTo(page, /deleted “Download some music”/);
  await page.keyboard.press("ArrowLeft");
  const gone = row(page, "Download some music");
  await expect(gone).toContainText("Deleted since");
  await expect(gone.getByRole("checkbox")).toBeDisabled();
  await gone.getByRole("button", { name: /Put back/ }).click();
  await expect(page.getByLabel("Add a todo")).toBeVisible();
  await expect(box(page, "Download some music")).toBeEnabled();
  await expect(moment(page)).toContainText("put “Download some music” back");
});

test("the evening apart can be seen from both copies", async ({ page }) => {
  await openList(page, MAYA, "Cabin weekend");
  await rewindTo(page, /Both copies joined/);
  await page.keyboard.press("ArrowLeft");
  const side = (name: string) =>
    page.getByRole("button", { name: `${name}’s copy` });
  await side("Leo").click();
  await expect(box(page, "Check the tires")).toBeChecked();
  await expect(box(page, "Pack the board games")).not.toBeChecked();
  await side("Maya").click();
  await expect(side("Maya")).toHaveAttribute("aria-pressed", "true");
  await expect(box(page, "Check the tires")).not.toBeChecked();
  await expect(box(page, "Marshmallows")).toBeVisible();
});

test("a todo's life has every change to it, and a way back", async ({
  page,
}) => {
  await openList(page, MAYA, "Cabin weekend");
  await page
    .getByRole("button", { name: /^Buy firewood and kindling/ })
    .click();
  const life = page.getByTestId("life").getByRole("listitem");
  await expect(life.first()).toContainText(
    "renamed “Buy firewood” to “Buy firewood and kindling”",
  );
  await expect(life.last()).toContainText("added “Buy firewood”");
  await life.nth(1).getByRole("button", { name: "Put back" }).click();
  await expect(box(page, "Buy firewood")).toBeVisible();
  await expect(row(page, "Buy firewood")).toContainText("Two bundles.");
});

test("two copies apart are joined, and asked only about what clashes", async ({
  page,
  context,
}) => {
  const leo = await context.newPage();
  await openList(page, MAYA, "Farm stand");
  await openList(leo, LEO, "Farm stand");
  const rename = async (at: Page, title: string) => {
    await at.getByRole("button", { name: "Eggs", exact: true }).click();
    await at.getByLabel("What to do").fill(title);
    await at.getByRole("button", { name: "Save" }).click();
    await expect(box(at, title)).toBeVisible();
  };

  for (const at of [page, leo]) {
    await at.bringToFront();
    await at.getByRole("button", { name: "Go offline" }).click();
    await expect(at.getByTestId("copy-bar")).toContainText("Offline");
  }
  await rename(leo, "Eggs, two dozen");
  await leo.getByLabel("Add a todo").fill("Honey");
  await leo.keyboard.press("Enter");
  await expect(leo.getByTestId("copy-bar")).toContainText("2 changes waiting");
  await page.bringToFront();
  await rename(page, "Eggs, a dozen");
  await box(page, "Sweet corn").click();
  await page.getByRole("button", { name: "Go online" }).click();
  await expect(page.getByTestId("copy-bar")).toContainText("In sync");

  await leo.bringToFront();
  await leo.getByRole("button", { name: "Go online" }).click();
  const clash = leo.getByTestId("clashes");
  await expect(clash).toContainText("Both copies changed the words of");
  await clash.getByRole("button", { name: "Eggs, a dozen" }).click();
  await expect(leo.getByTestId("copy-bar")).toContainText("In sync");
  await expect(box(leo, "Eggs, a dozen")).toBeVisible();
  await expect(box(leo, "Sweet corn")).toBeChecked();
  await expect(box(leo, "Honey")).toBeVisible();

  await page.bringToFront();
  await expect(box(page, "Honey")).toBeVisible();
});

test("lists seen together share a page, and stay lists of their own", async ({
  page,
}) => {
  await page.goto(MAYA);
  await page.getByRole("button", { name: "See lists together" }).click();
  const sheet = page.getByRole("dialog");
  await sheet.getByLabel("Name").fill("Sunday");
  for (const name of ["Around the house", "Hardware store"]) {
    await sheet.getByRole("checkbox", { name }).click();
  }
  await sheet.getByRole("button", { name: "See them together" }).click();
  await expect(
    page.getByRole("heading", { level: 1, name: "Sunday" }),
  ).toBeVisible();
  const hardware = page.getByRole("region", { name: "Hardware store" });
  await hardware.getByRole("checkbox", { name: "Lamp oil" }).click();
  await expect(moment(page)).toContainText("Maya ticked “Lamp oil”");

  /* Rewound, both lists are as they were at one moment. */
  await rewindTo(page, /started the list “Hardware store”/);
  await expect(hardware).toHaveCount(0);
  await expect(box(page, "Fix the dripping tap")).toBeVisible();
  await page.getByRole("button", { name: "Back to now" }).click();

  await hardware.getByRole("link", { name: "Hardware store" }).click();
  await expect(
    page.getByRole("heading", { level: 1, name: "Hardware store" }),
  ).toBeVisible();
  await expect(box(page, "Lamp oil")).toBeChecked();
});

test("a list sent from another app is taken in, then brought up to date", async ({
  page,
}) => {
  const send = async (hash: string) => {
    await page.goto("about:blank");
    await page.goto(`${MAYA}/bring#t=Cabin+shop&${hash}`);
  };
  await send("l=Co-op&a=Produce&i=4+lemons&i=Kale&l=Bakery&i=Rye+bread&n=3");
  await expect(page.getByText("Nothing is added until you say")).toBeVisible();
  await page.getByRole("button", { name: "Add to my lists" }).click();
  await expect(
    page.getByRole("heading", { level: 1, name: "Cabin shop" }),
  ).toBeVisible();
  await expect(moment(page)).toContainText("added 3 todos");
  await box(page, "4 lemons").click();
  await expect(box(page, "4 lemons")).toBeChecked();

  await send("l=Co-op&a=Produce&i=4+lemons&i=Limes&l=Bakery&i=Rye+bread&n=3");
  await expect(page.getByText("Comes off, not on it any more")).toBeVisible();
  await page.getByRole("button", { name: "Bring it up to date" }).click();
  await expect(box(page, "Limes")).toBeVisible();
  await expect(row(page, "Kale")).toHaveCount(0);
  await expect(box(page, "4 lemons")).toBeChecked();
  await expect(page.getByTestId("todo")).toHaveCount(3);
});

test("a plan is tried on a copy of the list, and used in part", async ({
  page,
}) => {
  await openList(page, MAYA, "Cabin weekend");
  await expect(box(page, "Marshmallows")).toBeVisible();
  await page.getByRole("link", { name: "If it rains" }).click();
  await expect(
    page.getByRole("heading", { level: 1, name: "If it rains" }),
  ).toBeVisible();
  await expect(row(page, "Marshmallows")).toContainText("Comes off");
  await expect(row(page, "Buy firewood for the stove")).toContainText("Was");
  await page.getByLabel("Add a todo").fill("Bring cards");
  await page.keyboard.press("Enter");
  await expect(row(page, "Bring cards")).toContainText("New");
  await expect(row(page, "Rain jackets")).toContainText("Moved");

  await page.getByRole("button", { name: "Use this plan" }).click();
  const sheet = page.getByRole("dialog");
  await sheet.getByRole("checkbox", { name: /^Marshmallows/ }).click();
  await sheet.getByRole("button", { name: "Use 4 changes" }).click();

  await expect(
    page.getByRole("heading", { level: 1, name: "Cabin weekend" }),
  ).toBeVisible();
  await expect(box(page, "Marshmallows")).toBeVisible();
  await expect(box(page, "Bring cards")).toBeVisible();
  await expect(page.getByRole("link", { name: "If it rains" })).toHaveCount(0);
  await expect(page.getByTestId("moment")).toContainText("used “If it rains”");
  /* One save, so one step back undoes the look of all of it. */
  await page.getByLabel("Go back in time").focus();
  await page.keyboard.press("ArrowLeft");
  await expect(box(page, "Bring cards")).toHaveCount(0);
});

test("a deleted list comes back with everything on it", async ({ page }) => {
  await openList(page, MAYA, "Around the house");
  const count = await page.getByTestId("todo").count();
  await page.getByRole("button", { name: /^Change/ }).click();
  await page.getByRole("button", { name: "Delete this list" }).click();
  await expect(page.getByRole("heading", { name: "Todo" })).toBeVisible();
  await expect(page.getByRole("link", { name: /^Around/ })).toHaveCount(0);

  await page.getByText("Deleted lists (1)").click();
  await page.getByRole("button", { name: /^Bring back/ }).click();
  await page.getByRole("link", { name: /^Around the house/ }).click();
  await expect(page.getByTestId("todo")).toHaveCount(count);
});

for (const colorScheme of ["light", "dark"] as const) {
  test(`fits a phone and reads well, ${colorScheme}`, async ({ page }) => {
    await page.emulateMedia({ colorScheme });
    const check = async (name: string) => {
      /* A sheet fades in, and is faint until it has. */
      await page.evaluate(() =>
        Promise.all(document.getAnimations().map((one) => one.finished)),
      );
      const { violations } = await new AxeBuilder({ page }).analyze();
      expect(violations.map(({ id, nodes }) => [id, nodes[0].html])).toEqual(
        [],
      );
      const over = await page.evaluate(
        () => document.documentElement.scrollWidth - window.innerWidth,
      );
      expect(over, name).toBeLessThanOrEqual(0);
      if (process.env.TODO_PICTURES) {
        await page.screenshot({
          path: `${process.env.TODO_PICTURES}/${colorScheme}-${name}.jpg`,
          type: "jpeg",
          quality: 60,
          scale: "css",
        });
      }
    };
    await page.setViewportSize({ width: 360, height: 800 });
    await page.goto(MAYA);
    await expect(page.getByTestId("copy-bar")).toContainText("In sync");
    await check("home");
    await page.getByRole("link", { name: /^Agenda/ }).click();
    await expect(page.getByRole("region", { name: "Overdue" })).toBeVisible();
    await check("agenda");
    await openList(page, MAYA, "Cabin weekend");
    await check("now");
    await rewindTo(page, /noted on “Print the trail map”/);
    await check("then");
    await page.getByRole("button", { name: "Back to now" }).click();
    await page.getByRole("button", { name: /^Print the trail map/ }).click();
    await expect(page.getByRole("dialog")).toBeVisible();
    await check("life");
    await openList(page, MAYA, "Saturday catch up");
    await check("together");
    await page.getByRole("button", { name: /^Change/ }).click();
    await expect(page.getByRole("dialog")).toBeVisible();
    await check("change");
    await page.goto(
      `${MAYA}/bring#t=Farm+stand&a=Produce&i=Eggs&i=Peaches&i=Plums&n=3`,
    );
    await expect(
      page.getByRole("button", { name: /up to date/ }),
    ).toBeVisible();
    await check("bring");
    await openList(page, MAYA, "Around the house");
    await page
      .getByLabel("Add a todo")
      .fill("Laundry every sat washer:1h15m dryer:55m #chores");
    await expect(page.getByTestId("quick")).toBeVisible();
    await check("quick");
    await page.getByLabel("Add a todo").fill("");
    await page.getByRole("button", { name: /^Fix the dripping tap/ }).click();
    await expect(page.getByLabel("Deadline, the day")).toBeVisible();
    await page.getByRole("button", { name: "Timer", exact: true }).click();
    await page.getByRole("button", { name: "Another timer" }).click();
    await check("carries");
    await page.keyboard.press("Escape");
    await page.getByRole("button", { name: /^Change/ }).click();
    await page.getByRole("button", { name: /try a plan/ }).click();
    await expect(
      page.getByRole("heading", { level: 1, name: /^What if/ }),
    ).toBeVisible();
    await page.getByLabel("Add a todo").fill("Paint the fence");
    await page.keyboard.press("Enter");
    await expect(page.getByText("New", { exact: true })).toBeVisible();
    await page.getByRole("checkbox").first().click();
    await expect(page.getByText("icked here").first()).toBeVisible();
    await check("plan");
    await page.getByRole("button", { name: "Use this plan" }).click();
    await expect(page.getByRole("dialog")).toBeVisible();
    await check("use");
  });
}
