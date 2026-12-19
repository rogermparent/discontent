import { notFound } from "next/navigation";
import { connection } from "next/server";
import { ShellSpike } from "@/pwa/shellSpike/ShellSpike";

/**
 * 70a spike: the app shell's prototype, `/test-shell/<a|b|c>`. Test-only:
 * a 404 unless the server runs with TEST_MODE, which only Playwright's
 * `dev:test` and `start:test` set (68r's deploy scan,
 * `test/urlGuard.test.ts`, holds every deploy path to that). Read per
 * request (`connection()`), never at build, so no build can bake it on.
 * See `docs/agent-epic-70.md`, 70a.
 */
export const metadata = { title: "Shell spike", robots: { index: false } };

export default async function ShellSpikePage({
  params,
  searchParams,
}: {
  params: Promise<{ page?: string[] }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await connection();
  if (!process.env.TEST_MODE) notFound();
  const { page = ["a"] } = await params;
  const name = page[0] ?? "a";
  if (page.length > 1 || !["a", "b", "c"].includes(name)) notFound();
  const { q } = await searchParams;
  /* A new mount per page and query, as a real page would be. */
  return <ShellSpike key={`${name}?${String(q ?? "")}`} page={name} />;
}
