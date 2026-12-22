import type { ReactNode } from "react";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { ViewsSpike } from "@/pwa/shellSpike/ViewsSpike";

/**
 * 70a item (c): the shell held in a layout above the routes it mirrors, so
 * a `router.refresh()` or a Back that renders another page swaps only
 * `children` and the views stay mounted (vercel/next.js#103384, #103461).
 * Test-only, like `/test-shell`: a 404 unless the server runs with
 * TEST_MODE (read per request). See `docs/agent-epic-70.md`, 70a (c).
 */
export const metadata = { title: "Held shell", robots: { index: false } };

export default async function HeldShellLayout({
  children,
}: {
  children: ReactNode;
}) {
  await connection();
  if (!process.env.TEST_MODE) notFound();
  return (
    <>
      <ViewsSpike base="/test-held" />
      <div data-testid="held-page">{children}</div>
    </>
  );
}
