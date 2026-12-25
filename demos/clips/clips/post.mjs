import { ready } from "../lib/page.mjs";
import { NEW_POST } from "../sample/blog.mjs";

/** Write a post, publish it, and find it on the front page. */
export default async function film(take, page, { blog }) {
  await page.goto(blog);
  const write = page.getByRole("link", { name: "Write a post" });
  await ready(write);

  const zoom = 1.36;
  await take.look({ x: 490, y: 0 }, zoom, { ms: 0 });
  take.caption("A small blog, built on Discontent");
  await take.hold(1500);
  await take.press(write);
  const title = page.getByLabel("Title");
  await take.cut(() => ready(title), { zoom });

  take.caption("Write a post");
  await take.press(title, { dx: -120 });
  await take.type(NEW_POST.title, 50);
  await take.hold(150);
  const body = page.locator("[data-lexical-editor='true']");
  await take.press(body, { dx: 120, dy: 30 });
  const [first, second] = NEW_POST.body;
  await take.type(first, 36);
  await page.keyboard.press("Enter");
  await take.hold(120);
  await take.type(second, 60);
  await take.hold(500);

  take.caption("Publish it");
  const publish = page.getByRole("button", { name: "Publish" });
  await take.look(publish, zoom, { start: true });
  await take.press(publish, { ms: 750 });
  await take.cut(
    async () => {
      await page.waitForURL(/\/posts\//);
      await page.getByRole("heading", { name: NEW_POST.title }).waitFor();
    },
    { zoom },
  );
  take.caption("The post has its page");
  await take.hold(400);
  take.poster();
  await take.hold(1500);
  await take.press(page.getByRole("link", { name: "Slow Miles" }));
  await take.cut(() => page.getByRole("listitem").nth(2).waitFor(), { zoom });
  take.caption("It's on the front page too");
  await take.hold(2200);
}
