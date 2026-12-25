import { startSite } from "../lib/servers.mjs";
import { pictures, ready } from "../lib/page.mjs";

/** Press Build, and open the plain site it makes. */
export default async function film(take, page, { editor, site }) {
  await page.goto(`${editor}/export`);
  const build = page.getByRole("button", { name: "Build", exact: true });
  await ready(build);
  await page.evaluate((top) => window.scrollTo(0, top), 10_000);
  const log = page.locator("form", { has: build }).locator("pre").locator("..");
  await build.evaluate((element) =>
    window.scrollTo(0, element.getBoundingClientRect().top + scrollY - 110),
  );

  take.caption("Build turns it all into plain files");
  await take.hold(900);
  await take.press(build);
  await take.look(log, 1.25, { start: true });
  const began = take.time;
  const running = page.getByText("running...");
  const took = await take.during(async () => {
    await running.waitFor();
    /* The newest line stays in sight, as a person would scroll it. */
    const follow = setInterval(() => {
      log
        .evaluate((element) => {
          element.scrollTop = element.scrollHeight;
        })
        .catch(() => undefined);
    }, 100);
    try {
      await running.waitFor({ state: "detached", timeout: 300_000 });
    } finally {
      clearInterval(follow);
    }
  }, 5200);
  await log.getByText(/Photos: kept/).waitFor();
  take.caption(
    `Sped up: it took ${Math.round(took / 1000)} seconds`,
    began + 1500,
  );
  await take.hold(900);

  const stop = await startSite();
  await take.look(null, 1, { ms: 500 });
  await take.hold(550);
  await page.goto(site);
  const card = page.getByRole("link", { name: /miso noodle bowl/i }).first();
  await ready(card);
  await pictures(page);
  take.caption("The site needs no editor to run");
  await take.hold(1500);
  await take.scrollTo(card, { from: 200, ms: 700 });
  await take.press(card);
  const name = page.getByRole("heading", { name: "Miso noodle bowl" });
  await take.during(async () => {
    await page.waitForURL(/\/recipe\//);
    await name.waitFor();
    await pictures(page);
  }, 300);
  await take.hold(700);
  await take.scrollTo(name, { from: 250, ms: 800 });
  take.poster();
  await take.hold(2000);
  await stop();
}
