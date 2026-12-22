import type { ReactNode } from "react";
import { notFound } from "next/navigation";
import { connection } from "next/server";

/**
 * 70a item (e1): parallel routes as views. `children` matches
 * `/test-views/m/<name>`, the `@side` slot `/test-views/s/<name>`: one URL
 * space each, so a soft navigation in one leaves the other where it was.
 * Test-only, like `/test-shell`: a 404 unless the server runs with
 * TEST_MODE (read per request). See `docs/agent-epic-70.md`, 70a (e).
 */
export const metadata = { title: "Views spike", robots: { index: false } };

export default async function ViewsLayout({
  children,
  side,
}: {
  children: ReactNode;
  side: ReactNode;
}) {
  await connection();
  if (!process.env.TEST_MODE) notFound();
  return (
    <main className="grid grid-cols-2 gap-3 p-4" data-testid="views-layout">
      <div data-testid="pane-main">{children}</div>
      <div data-testid="pane-side">{side}</div>
    </main>
  );
}
