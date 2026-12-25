import { test, expect } from "../support/test";
import { expectMode, expectNoViolations } from "../support/a11y";
import { signIn } from "../support/helpers";
import { expectHydrated } from "../support/hydration";

/*
 * The cook view read aloud (docs/cook-aloud.md) on a phone: what is said as the
 * steps go by, and buttons a palm can hit. The browser here has no voice, so a
 * stand-in keeps what it was given; how it sounds is for a real phone.
 */

const TART = {
  name: "Plum Tart",
  slug: "aloud-plum-tart",
  ingredients: ["2 cups flour", "3 plums"],
  instructions: [
    { text: "Sift the flour." },
    { text: "Bake for 40 minutes." },
    { text: "Cool it." },
  ],
};

test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

test("each step is said as it comes up, with buttons for a palm", async ({
  page,
  resetData,
  request,
  createApiToken,
}) => {
  await resetData("two-pages");
  const made = await request.post("/api/recipes", {
    headers: { authorization: `Bearer ${await createApiToken()}` },
    data: TART,
  });
  expect(made.status()).toBe(201);
  await page.addInitScript(() => {
    const said: string[] = [];
    const voice = {
      lang: "en-US",
      localService: true,
      default: true,
      voiceURI: "own",
    };
    Object.assign(window, { said });
    Object.defineProperty(window, "SpeechSynthesisUtterance", {
      value: class {
        constructor(readonly text: string) {}
      },
    });
    Object.defineProperty(window, "speechSynthesis", {
      value: {
        getVoices: () => [voice],
        cancel: () => {},
        speak: ({ text }: { text: string }) => said.push(text),
        addEventListener: () => {},
        removeEventListener: () => {},
      },
    });
  });
  const said = () =>
    page.evaluate(() =>
      (window as unknown as { said: string[] }).said.join(" "),
    );

  await page.goto("/");
  await signIn(page);
  await page.goto(`/recipe/${TART.slug}?cook=1`);
  const view = page.getByRole("dialog", { name: `Cook view: ${TART.name}` });
  const aloud = view.getByRole("button", { name: "Read aloud" });
  await expectHydrated(aloud);
  await aloud.tap();
  await expect.poll(said).toContain("Sift the flour.");

  const taps = view.getByTestId("big-taps");
  for (const name of ["Back", "Say again", "Done, next"]) {
    const box = await taps.getByRole("button", { name }).boundingBox();
    expect(box!.height, name).toBeGreaterThanOrEqual(100);
    expect(box!.width, name).toBeGreaterThanOrEqual(80);
  }
  await taps.getByRole("button", { name: "Done, next" }).tap();
  await expect.poll(said).toContain("Bake for 40 minutes.");
  await expect(
    taps.getByRole("button", { name: /^Start the 40 minutes timer/ }),
  ).toBeVisible();
  for (const mode of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme: mode, reducedMotion: "reduce" });
    await expectMode(page, mode);
    await expectNoViolations(page, { include: ["[data-testid=big-taps]"] });
  }
});
