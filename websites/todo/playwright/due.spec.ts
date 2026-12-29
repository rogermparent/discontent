import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { chromium, expect, test } from "@playwright/test";
import { APP, box, signedIn } from "./as-ada";

/** One todo, from the files of the app that people sign in to. */
function todoNamed(title: string) {
  const folder = path.resolve(
    __dirname,
    "../test-copies-phone/lists/todos/data",
  );
  for (const id of readdirSync(folder)) {
    const todo = JSON.parse(
      readFileSync(path.join(folder, id, "todo.json"), "utf8"),
    ) as { title: string; deadline?: string };
    if (todo.title === title) return { id, deadline: todo.deadline };
  }
  throw new Error(`There is no “${title}”.`);
}

/* The alerts need the service worker, and so a build. */
test.skip(!process.env.PLAYWRIGHT_BUILD, "Only on a build");

test("a deadline alerts the phone, and Tomorrow and Done do what they say", async () => {
  /* The browser with a window's insides, which can show a notification. */
  const browser = await chromium.launch({ channel: "chromium" });
  const { page, context } = await signedIn(browser);
  await context.grantPermissions(["notifications"], { origin: APP });
  await page.getByRole("button", { name: /^New list/ }).click();
  await page.getByLabel("Name").fill("Bills");
  await page.getByRole("button", { name: "Start it" }).click();
  await expect(
    page.getByRole("heading", { level: 1, name: "Bills" }),
  ).toBeVisible();
  const url = new URL(page.url()).pathname;
  await page.getByLabel("Add a todo").fill("Pay rent by today 5pm");
  await page.keyboard.press("Enter");
  const rent = page.getByTestId("todo").filter({ has: box(page, "Pay rent") });
  await expect(page.getByTestId("moment")).toContainText("added “Pay rent”");
  const worker =
    context.serviceWorkers()[0] ??
    (await context.waitForEvent("serviceworker"));
  await page.evaluate(() => navigator.serviceWorker.ready);

  const session = await context.newCDPSession(page);
  const found = new Promise<string>((resolve) =>
    session.on("ServiceWorker.workerRegistrationUpdated", (event) => {
      const [one] = event.registrations;
      if (one) resolve(one.registrationId);
    }),
  );
  await session.send("ServiceWorker.enable");
  const registrationId = await found;

  /* The todo as the lists have it: what the server would send. */
  const due = () => todoNamed("Pay rent");
  const push = async (deadline: string, id: string) =>
    session.send("ServiceWorker.deliverPushMessage", {
      origin: APP,
      registrationId,
      data: JSON.stringify({
        due: { id, title: "Pay rent", list: "Bills", url, deadline },
      }),
    });
  const shown = () =>
    worker.evaluate(async () => {
      const { registration } = self as unknown as {
        registration: ServiceWorkerRegistration;
      };
      return (await registration.getNotifications()).map(({ title }) => title);
    });
  /* A press on a button of the alert, as the phone tells the worker of it. */
  const press = (action: string) =>
    worker.evaluate(async (action) => {
      const scope = self as unknown as {
        registration: ServiceWorkerRegistration;
        dispatchEvent: (event: Event) => void;
        NotificationEvent: new (type: string, init: object) => Event;
      };
      const [notification] = await scope.registration.getNotifications();
      scope.dispatchEvent(
        new scope.NotificationEvent("notificationclick", {
          notification,
          action,
        }),
      );
    }, action);

  const { id, deadline } = due();
  await push(deadline!, id);
  await expect.poll(shown).toEqual(["Pay rent"]);
  await press("tomorrow");
  await expect(rent).toContainText("Due tomorrow 5 PM", { timeout: 15_000 });
  await expect.poll(shown).toEqual([]);

  await push(due().deadline!, id);
  await expect.poll(shown).toEqual(["Pay rent"]);
  /* Away from home the answer waits, and the next look at the app sends it. */
  await context.setOffline(true);
  await press("done");
  await expect.poll(shown).toEqual(["Pay rent: done, not sent yet"]);
  await context.setOffline(false);
  await page.reload();
  await expect(box(page, "Pay rent")).toBeChecked({ timeout: 20_000 });
  await expect.poll(shown).toEqual([]);
  await browser.close();
});
