import { redirect } from "next/navigation";
import { withQuery } from "@/curator/withQuery";

export const dynamic = "force-dynamic";

/**
 * `/suggest` (66b's Suggestions page) is part of `/curator` since 66e: a
 * redirect there, any query as it is (the hand-off's `?prompt`, `?ask` and
 * `?intent` keep their meaning). Its ready asks and Tonight's ideas are the
 * suggestions. The curator's rule (sign-in) is the curator page's.
 */
export default async function SuggestPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  redirect(withQuery("/curator", await searchParams));
}
