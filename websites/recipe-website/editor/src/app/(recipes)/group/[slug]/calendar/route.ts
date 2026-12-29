import { getGroupBySlug } from "recipe-website-common/controller/data/readGroups";
import { readPlanPage } from "recipe-website-common/controller/data/readPlanPage";
import { resolveGroupItems } from "recipe-website-common/controller/data/resolveGroupItems";
import { planEvents, planIcs } from "recipe-website-common/util/planIcs";
import { groupMovedOrNotFound } from "../../../formerSlugRedirect";

export const dynamic = "force-dynamic";

/**
 * `GET /group/<slug>/calendar`: a dated plan as a calendar file, for "Add to
 * calendar". `?prep=1` adds the days to start its make-ahead work. As public
 * as the plan's page, which shows the same.
 *
 * A plan with no day set answers 404 in words: there is nothing to add.
 */
export async function GET(
  request: Request,
  { params }: { params: Promise<{ slug: string }> },
) {
  const { slug } = await params;
  const { searchParams } = new URL(request.url);
  let group;
  try {
    group = await getGroupBySlug({ slug });
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT") {
      return groupMovedOrNotFound(slug, {
        suffix: "/calendar",
        search: Object.fromEntries(searchParams),
      });
    }
    throw error;
  }

  const now = Date.now();
  const plan = await readPlanPage(group, slug, await resolveGroupItems(group));
  const events = planEvents(
    {
      ...plan,
      ...(group.formerSlugs ? { formerSlugs: group.formerSlugs } : {}),
    },
    { now, prep: searchParams.get("prep") === "1" },
  );
  if (events.length === 0) {
    return new Response("This plan has no day set, so there is no event.", {
      status: 404,
      headers: { "content-type": "text/plain; charset=utf-8" },
    });
  }
  const url = pageUrl(request, slug);
  return new Response(planIcs(events, { now, ...(url ? { url } : {}) }), {
    headers: {
      "content-type": "text/calendar; charset=utf-8",
      "content-disposition": `attachment; filename="${slug.replace(/[^\w.-]+/g, "-")}.ics"`,
      "cache-control": "no-store",
    },
  });
}

/**
 * The plan's page at the address it was asked for on, which is the one that
 * works for whoever asked. Behind a proxy the request's own URL is this
 * process's, so the host comes from the headers.
 */
function pageUrl(request: Request, slug: string): string | undefined {
  const first = (name: string) =>
    request.headers.get(name)?.split(",")[0].trim();
  const host = first("x-forwarded-host") || first("host");
  if (!host || !/^(?:[\w.-]+|\[[\da-f:.]+\])(?::\d+)?$/i.test(host)) {
    return undefined;
  }
  const https = (
    first("x-forwarded-proto") || new URL(request.url).protocol
  ).startsWith("https");
  return `${https ? "https" : "http"}://${host}/group/${encodeURIComponent(slug)}`;
}
