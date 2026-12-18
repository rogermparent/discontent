import { redirect } from "next/navigation";
import { withQuery } from "@/curator/withQuery";

export const dynamic = "force-dynamic";

/**
 * `/suggest` (66b's Suggestions page) is `/curator`'s Build it panel since
 * 66e (Roger: "seamlessly linking the two"): a redirect to
 * `/curator?build=plan`, 66b's opening choice (a week of dinners). Any
 * query comes along as it is — the hand-off's `?prompt`, `?ask` and
 * `?intent` keep their meaning there — and its own `build` wins. With an
 * ask handed (`?prompt` or `?ask`), no `build=plan` is added: the ask is
 * the person's, not Plan meals'. The curator's rule (sign-in, a model set
 * up) is the curator page's.
 */
export default async function SuggestPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const query = await searchParams;
  const handed = query.prompt !== undefined || query.ask !== undefined;
  redirect(
    withQuery("/curator", { ...(handed ? {} : { build: "plan" }), ...query }),
  );
}
