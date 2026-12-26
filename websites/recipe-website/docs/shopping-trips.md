# Buy now, buy Thursday

A week's plan went on the shopping list as one trip, so Friday's fish was
bought on Sunday. A dated plan can now be two trips on the same list.

## What it does

- **At home (Plan)**, once a dated plan is on the list, a **Two trips?** panel
  offers a day to go again and ticks what would wait for it. Untick what should
  be bought now, then "Buy 4 things on Thursday".
- **In the store (Shop)** the list is this trip only. The rest is folded under
  "Thursday" at the end. A row there ticks as any other, with no signal too:
  good salmon today joins this trip.
- **On Thursday** the waiting lines are back on the list by themselves.
- **Either way by hand:** with a trip planned, a row's menu has "Buy it on
  Thursday", or "Buy it on this trip". "Make it one trip" undoes it all.
- **Export** gives this trip, with a box to add what waits. The bottom bar's
  number counts this trip.

## What waits

Only what won't keep, needed on that day or later (`keepsShort` in
`common/util/shoppingTrips.ts`): fresh fish and shellfish, soft herbs, salad
greens and berries. Never a line that says frozen, canned, dried or smoked, nor
a spoonful of a herb that doesn't say fresh. Rosemary, kale, chicken and mince
are bought now unless somebody moves them.

The panel shows only when something that won't keep is needed three days from
now or later, and starts on the first such day.

## Where it is kept

Two optional fields on a list item, `YYYY-MM-DD`:

- `day`: when its dish needs it, written when a plan is added. It is the day
  the plan states (`rowDays` in `planCalendar.ts`), or the day before for a dish
  that marinates overnight. A plan with no day has none, and gets no panel.
  Lines already on a list, or added by an older editor, have none either: add
  the plan again.
- `buyOn`: the day somebody chose. The line waits while that day is ahead and
  it isn't ticked, so nothing has to be switched over when the day comes.

An ingredient both halves use is split by day, each with its own amount. One
whose total somebody set by hand ("3 bunches" for both) stays whole on this
trip, since that amount can't be split.

Planning needs the editor (one `PATCH /api/shopping` with `buyOn: {ids, day}`,
one commit). Everything after works offline: the kept list has both fields.
An older editor that rewrites an item drops them, and the line is on this trip.

## Not done

- A plan whose dinners move later: its lines keep the day they were added for.
- The public site's own lists, which have no Plan and Shop.
- The CLI and the agents' tools see the whole list, both trips.
