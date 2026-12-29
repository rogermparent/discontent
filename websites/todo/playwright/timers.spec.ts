import { chromium, expect, test, type Page } from "@playwright/test";
import { APP, box, signedIn } from "./as-ada";

/* The alerts need the service worker, and so a build. */
test.skip(!process.env.PLAYWRIGHT_BUILD, "Only on a build");

const running = (page: Page) => page.getByRole("link", { name: /^Washer/ });

test("a washer from a template, on two devices, until it is ticked off", async ({
  browser,
}) => {
  const { page, context } = await signedIn(browser);
  await page.getByRole("button", { name: "Washer, 1h 15m" }).click();
  await page.getByLabel("On which list").selectOption("Farm stand");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);

  await page.getByRole("button", { name: /^Start Washer/ }).click();
  await expect(running(page)).toContainText(/Washer.*1:14:/);
  /* Closed and opened again. */
  await page.reload();
  await expect(running(page)).toContainText(/Washer.*1:14:/);

  const { page: laptop, context: other } = await signedIn(browser);
  await laptop.getByRole("link", { name: /^Farm stand/ }).click();
  const washer = laptop.getByTestId("todo").filter({ hasText: "Washer" });
  await expect(washer.getByRole("timer")).toContainText("1:14:");
  await washer.getByRole("button", { name: /^Timer of/ }).click();
  await laptop.getByRole("button", { name: "Pause" }).click();
  await laptop.keyboard.press("Escape");
  await expect(washer.getByRole("timer")).toContainText("Paused");
  await page.bringToFront();
  await expect(running(page)).toContainText("Paused", { timeout: 15_000 });

  await laptop.bringToFront();
  await box(laptop, "Washer").click();
  await expect(washer.getByRole("timer")).toHaveCount(0);
  await page.bringToFront();
  await expect(running(page)).toHaveCount(0, { timeout: 15_000 });
  /* The next load is the same todo again. */
  await page.getByRole("button", { name: /^Start Washer/ }).click();
  await expect(running(page)).toContainText("1:1");
  await page.getByRole("link", { name: /^Farm stand/ }).click();
  await expect(
    page.getByTestId("todo").filter({ hasText: "Washer" }),
  ).toHaveCount(1);
  await box(page, "Washer").click();
  await other.close();
  await context.close();
});

test("a push rings the phone with the app closed, and Stop stops it", async () => {
  /* The browser with a window's insides, which can show a notification. */
  const browser = await chromium.launch({ channel: "chromium" });
  const { page, context } = await signedIn(browser);
  await context.grantPermissions(["notifications"], { origin: APP });
  const worker =
    context.serviceWorkers()[0] ??
    (await context.waitForEvent("serviceworker"));
  await page.evaluate(() => navigator.serviceWorker.ready);

  const browserSession = await context.newCDPSession(page);
  const registration = new Promise<string>((found) =>
    browserSession.on("ServiceWorker.workerRegistrationUpdated", (event) => {
      const [one] = event.registrations;
      if (one) found(one.registrationId);
    }),
  );
  await browserSession.send("ServiceWorker.enable");
  const registrationId = await registration;

  const timer = await page.evaluate(async () => {
    const now = Date.now();
    const timer = {
      id: "dryer",
      label: "Dryer",
      url: "/",
      seconds: 60,
      at: now,
      endsAt: now - 1000,
    };
    await fetch("/api/timers", {
      method: "POST",
      body: JSON.stringify({
        sentAt: now,
        changes: [{ id: timer.id, at: now, timer }],
      }),
    });
    return timer;
  });
  /* Another page in front, as when the phone is on something else. */
  const elsewhere = await context.newPage();
  await elsewhere.goto("about:blank");
  await elsewhere.bringToFront();
  await browserSession.send("ServiceWorker.deliverPushMessage", {
    origin: APP,
    registrationId,
    data: JSON.stringify({ timer, now: Date.now() }),
  });
  const shown = () =>
    worker.evaluate(async () => {
      const { registration } = self as unknown as {
        registration: ServiceWorkerRegistration;
      };
      return (await registration.getNotifications()).map(({ title }) => title);
    });
  await expect.poll(shown).toEqual(["Dryer: time’s up"]);

  /* Heard on another device: this one goes quiet by itself. */
  await page.evaluate(async (timer) => {
    const at = Date.now();
    await fetch("/api/timers", {
      method: "POST",
      body: JSON.stringify({
        sentAt: at,
        changes: [{ id: timer.id, at, timer: { ...timer, at, heard: true } }],
      }),
    });
  }, timer);
  await expect.poll(shown, { timeout: 15_000 }).toEqual([]);
  await browser.close();
});
