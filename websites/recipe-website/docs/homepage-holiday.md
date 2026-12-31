# The next holiday on the homepage

"Next up" has two forms, and the reader's day picks which (`homepageDay`'s
`lead`):

- **With a plan** (`LeadPlan`, `Suggestions` in `Homepage/Feasts.tsx`): the plan's
  recipes first, in the plan's order, each under its row's own label or else its
  course. "More ideas for Thanksgiving" follows, small: one dish a course from the
  holiday's menu, never one the plan has.
- **With none**: the menu by course, as since 48e.

## Which plan

A plan is a holiday's by its tag (the holiday's, or a tag under it), never by a
date alone: a plan dated for the day with no such tag stays a card of its own.

Of several, the first in the order the list already had (`holidayPlanYears`):

1. this year's, the ones with a day set first, soonest first, then the newest;
2. one dated a later year, marked "check the date?";
3. the latest earlier year's, headed "Plan from Thanksgiving 2025", with "Start a
   2026 plan" under it for an editor.

The rest stay as rows with their names. A plan with nothing on it doesn't lead.

## How much of it

Twelve recipes at most (`planLines.ts`), then "and 3 more on the plan". A phone
shows six and "Show 6 more", unless only one or two would be hidden. A recipe on
two rows (leftovers, a second batch) shows once.

The page is static on the public site, so the server can't know which plan will
lead: it draws the larger pictures for those that may (`mayLead`), from its own
day on.

## On the public site

The same: a plan's name and recipes are public already, on its own page. Its
shopping list button and "Start a plan" are a signed-in editor's only.
