import NewGroupForm from "./form";
import { getGroupBySlug } from "recipe-website-common/controller/data/readGroups";
import { readPlanHoliday } from "recipe-website-common/controller/data/readPlanPage";
import type { Group } from "recipe-website-common/controller/types";
import {
  holidayDayIn,
  lookBackOf,
  nextPlanHref,
  nextPlanItems,
  nextPlanName,
  planOverDay,
} from "recipe-website-common/util/planLookBack";
import { curationContextFor } from "recipe-editor/controller/apiContext";
import { readCookedLog } from "recipe-editor/controller/curation/cooked";
import { readLookBacks } from "recipe-editor/controller/curation/lookBack";
import { readHolidayChoices } from "recipe-website-common/controller/data/readHolidays";
import { readTagPicker } from "recipe-website-common/controller/data/readTermPage";
import {
  groupPrefill,
  groupPrefillHref,
} from "recipe-website-common/controller/groupPrefill";
import {
  PageMain,
  PageSection,
} from "recipe-website-common/components/PageLayout";
import { auth, redirectToLogin } from "@/auth";

type Param = string | string[] | undefined;

const one = (value: Param) => (Array.isArray(value) ? value[0] : value);

/**
 * 72b: `?from=<plan>&year=` — a plan to make again, as it stands but for what
 * its look back says: the dishes skipped left out, the amounts changed. It
 * takes the holiday's day in that year, so a plan started the day after
 * Christmas is next year's. Nothing is saved until the form is.
 */
async function planAgain(
  email: string,
  slug: string,
  year: number,
): Promise<Partial<Group> | undefined> {
  const group = await getGroupBySlug({ slug }).catch(() => undefined);
  if (!group) return undefined;
  const rule = (await readPlanHoliday(group.tags))?.rule;
  const ctx = curationContextFor(email);
  const plans = [slug, ...(group.formerSlugs ?? [])];
  const [lookBacks, log] = await Promise.all([
    readLookBacks(ctx).catch(() => []),
    readCookedLog(ctx).catch(() => []),
  ]);
  const over = planOverDay(
    { date: group.date, ...(rule ? { rule } : {}) },
    group.items,
    log.find(({ plan }) => plans.includes(plan ?? ""))?.date,
  );
  const day = holidayDayIn(rule, year);
  return {
    name: nextPlanName(group.name, year),
    kind: "meal-plan",
    ...(group.description ? { description: group.description } : {}),
    ...(group.tags ? { tags: group.tags } : {}),
    ...(day ? { date: Date.parse(day) } : {}),
    items: nextPlanItems(
      group.items,
      lookBackOf(lookBacks, { slug, formerSlugs: group.formerSlugs }, over),
    ),
  };
}

export default async function NewGroup({
  searchParams,
}: {
  searchParams: Promise<{
    recipe?: Param;
    name?: Param;
    tags?: Param;
    label?: Param;
    from?: Param;
    year?: Param;
  }>;
}) {
  const query = await searchParams;
  /*
   * `?recipe=` (a recipe page's "Group" button) and, since 48e, the
   * homepage's "Start a plan from the menu": a name, tags and a labelled
   * dish per course. Read back through `groupPrefill`, bounded and checked;
   * nothing is saved until the form is submitted.
   */
  const prefill = groupPrefill(query);
  const from = one(query.from);
  const year = Number(one(query.year)) || new Date().getFullYear();

  const user = await auth();
  if (!user) {
    /*
     * The preselection has to survive the sign-in round trip, or the "Group"
     * button on a recipe page loses its whole point for a signed-out owner.
     */
    return redirectToLogin(
      from
        ? nextPlanHref(from, year)
        : prefill
          ? groupPrefillHref(prefill)
          : "/group/new",
    );
  }

  const email = user.user?.email;
  const [again, tagPicker, holidays] = await Promise.all([
    from && email ? planAgain(email, from, year) : undefined,
    readTagPicker(),
    readHolidayChoices().catch(() => []),
  ]);

  return (
    <PageMain>
      <PageSection maxWidth="xl" grow>
        <NewGroupForm
          prefill={again ?? prefill}
          tagPicker={tagPicker}
          holidays={holidays}
        />
      </PageSection>
    </PageMain>
  );
}
