import { ready } from "../lib/page.mjs";
import { NEW_POST } from "../sample/blog.mjs";

/** Write a post, publish it, and find it on the front page. */
export default async function film(take, page, { blog }) {
  await page.goto(blog);
  const write = page.getByRole("link", { name: "Write a post" });
  await ready(write);

  take.caption("A small blog, built on Discontent");
  await take.hold(1500);
  await take.press(write);
  const title = page.getByLabel("Title");
  await take.during(() => ready(title), 250);

  take.caption("Write a post");
  await take.look(title, 1.35);
  await take.press(title, { dx: -120 });
  await take.type(NEW_POST.title);
  await take.hold(200);
  const body = page.locator("[data-lexical-editor='true']");
  await take.press(body, { dx: -120, dy: -50 });
  await take.type(NEW_POST.body, 45);
  await take.hold(400);

  await take.look(null, 1);
  take.caption("Publish it");
  await take.press(page.getByRole("button", { name: "Publish" }));
  await take.during(async () => {
    await page.waitForURL(/\/posts\//);
    await page.getByRole("heading", { name: NEW_POST.title }).waitFor();
  }, 400);
  take.caption("The post has its page");
  take.poster();
  await take.hold(1800);
  await take.press(page.getByRole("link", { name: "Slow Miles" }));
  await take.during(() => page.getByRole("listitem").nth(2).waitFor(), 250);
  take.caption("And it leads the front page");
  await take.hold(2300);
}
