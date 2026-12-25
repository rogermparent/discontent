import { notFound } from "next/navigation";
import { connection } from "next/server";
import { CrashButton } from "./CrashButton";

/**
 * A page that crashes, for `not-found.spec.ts`: on the server with
 * `?server=1`, else in the browser when its button is pressed. Test-only,
 * like `/test-shell`: a 404 unless the server runs with TEST_MODE (read per
 * request).
 */
export const metadata = { title: "Crash", robots: { index: false } };

export default async function CrashPage({
  searchParams,
}: {
  searchParams: Promise<{ server?: string }>;
}) {
  await connection();
  if (!process.env.TEST_MODE) notFound();
  if ((await searchParams).server) throw new Error("Crashed on the server");
  return <CrashButton />;
}
