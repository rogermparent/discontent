import { BAKING_HOST } from "../sample/bakingPage.mjs";
import { pictures, ready } from "../lib/page.mjs";

/** Paste a link, fix a line, add one, save, and there is the page. */
export default async function film(take, page, { editor }) {
  await page.goto(`${editor}/new-recipe`);
  const link = page.getByLabel("Import from URL");
  const read = page.getByRole("button", { name: "Import", exact: true });
  await ready(read);

  take.caption("Paste a link to a recipe");
  await take.hold(700);
  await take.look(link, 1.6);
  await take.press(link, { dx: -140 });
  await take.hold(250);
  await take.paste(`http://${BAKING_HOST}/lemon-oat-bars`);
  await take.press(read);
  take.caption("The editor reads the page");
  await take.during(
    () =>
      page
        .getByRole("button", { name: /^Ingredient 4: 1 1\/4 cups sugar/ })
        .waitFor(),
    1100,
  );
  await pictures(page);
  await take.look(null, 1);
  await take.hold(900);

  const sugar = page.getByRole("button", { name: /^Ingredient 4:/ });
  await take.scrollTo(sugar, { from: 270, ms: 1000 });
  take.caption("Fix a line, or add one");
  await take.look(sugar, 1.75);
  await take.press(sugar, { dx: -180 });
  await page.keyboard.press("Home");
  for (let i = 0; i < "1 1/4 cups".length; i++) {
    await page.keyboard.press("Shift+ArrowRight");
  }
  await take.hold(450);
  await take.type("1 cup", 90);
  await take.hold(350);
  await page.keyboard.press("Enter");
  await take.press(page.getByRole("button", { name: "Add ingredient" }));
  await take.hold(200);
  await take.type("1 pinch salt", 60);
  await take.hold(350);
  await page.keyboard.press("Enter");

  await take.look(null, 1);
  take.caption("Save it");
  await take.press(
    page
      .getByRole("button", { name: "Create recipe" })
      .filter({ visible: true }),
    { ms: 800 },
  );
  await take.during(async () => {
    await page.waitForURL(/\/recipe\/lemon-oat-bars/);
    await page.getByRole("heading", { name: "Lemon oat bars" }).waitFor();
    await pictures(page);
  }, 500);
  take.caption("It has a page of its own");
  await take.hold(1300);
  take.poster();
  await take.scrollTo(page.getByText("Ingredients", { exact: true }).first(), {
    from: 90,
    ms: 1000,
  });
  await take.hold(1900);
}
