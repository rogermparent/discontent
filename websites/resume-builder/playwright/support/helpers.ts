import { expect, type Page } from "@playwright/test";

export async function checkResumesInOrder(
  page: Page,
  names: string[],
): Promise<void> {
  const items = page.getByRole("listitem");
  await expect(items).toHaveCount(names.length);
  for (let i = 0; i < names.length; i++) {
    await expect(items.nth(i).getByText(names[i])).toBeVisible();
  }
}

/** Delete asks first; this answers yes. */
export async function deleteOpenResume(page: Page): Promise<void> {
  await page.getByRole("button", { name: "Delete", exact: true }).click();
  await page.getByRole("button", { name: "Delete resume" }).click();
}
