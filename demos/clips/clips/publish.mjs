import { pictures, ready } from "../lib/page.mjs";
import { PORTS } from "../lib/servers.mjs";
import { startHost } from "../stand-in/host.mjs";

/** Press Deploy, and open what the practice host received. */
export default async function film(take, page, { editor }) {
  const host = await startHost({
    apiPort: PORTS.practiceApi,
    sitePort: PORTS.practiceSite,
  });
  try {
    await deployAndOpen(take, page, editor, host);
  } finally {
    host.close();
  }
}

async function deployAndOpen(take, page, editor, host) {
  await page.goto(`${editor}/export`);
  const deploy = page.getByRole("button", { name: "Deploy", exact: true });
  await ready(deploy);
  const log = page
    .locator("form", { has: deploy })
    .locator("pre")
    .locator("..");
  await deploy.evaluate((element) =>
    window.scrollTo(0, element.getBoundingClientRect().top + scrollY - 110),
  );

  take.caption("Deploy sends the site to a host");
  await take.hold(1100);
  await take.press(deploy);
  await take.look(log, 1.25, { start: true });
  const running = page.getByText("running...");
  await take.during(async () => {
    await running.waitFor();
    await running.waitFor({ state: "detached", timeout: 120_000 });
  }, 3000);
  await log.evaluate((element) => {
    element.scrollTop = element.scrollHeight;
  });
  await log.getByText(/Deployment complete/).waitFor();
  take.caption("Here, a practice host on the same machine");
  await take.hold(2600);

  await take.look(null, 1, { ms: 500 });
  await take.hold(550);
  await page.goto(host.address);
  const card = page.getByRole("link", { name: /tomato soup/i }).first();
  await ready(card);
  await pictures(page);
  take.caption("The same pages, now served by the host");
  await take.hold(1700);
  await take.scrollTo(card, { from: 200, ms: 700 });
  await take.press(card);
  const name = page.getByRole("heading", { name: "Tomato soup" });
  await take.during(async () => {
    await page.waitForURL(/\/recipe\//);
    await name.waitFor();
    await pictures(page);
  }, 300);
  await take.hold(700);
  await take.scrollTo(name, { from: 250, ms: 800 });
  take.poster();
  await take.hold(2000);
}
