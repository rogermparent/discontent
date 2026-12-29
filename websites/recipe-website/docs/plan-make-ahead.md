# Make-ahead work on real days

A meal plan says which day to start each thaw, marinade, soak and long chill,
counted back from the day it is eaten. The plan page lists them by day under
Make ahead, with "Start this today" above its modes; the signed-in homepage has
today's across the plans. Nothing shows on a day with nothing to start.

- `common/util/prepSteps.ts`: what a recipe needs started early.
- `common/util/planCalendar.ts`: the day each row is eaten, counting back, the
  words.
- `common/components/PlanPrep/`: the list and the "Start this today" card.
- `readHomePrep` in `Homepage/route.tsx`: the homepage's, for the editor only.

Moving a planned dish to another day, and cutting done once for several dishes:
[plan-changes.md](plan-changes.md).

## Which day a dish is eaten

Only ever a day the plan states. In order: a whole-day plan's `day`; a day
label ("Wed · dinner") in the week from the plan's date; the plan's own date,
where one was set (`explicitShape`, or a date still ahead); the holiday it is
filed under, on the occurrence it serves (`planOccurrenceYear`). A plan with
only its save time has no days: its page says to set a date. A collection has
none either, and a plan that is over goes back to the undated panel.

## Counting back

- 8 hours or more, or overnight: the day before. 24 hours is one day, 36 is two.
- Breakfast counts from 2 hours and lunch from 4, since there is less of the day.
- A chill that may start early ("or overnight", "up to 3 days") goes on the day
  before: the easy day for it.
- Other waits from 2 hours (4 out of the fridge) are listed on the day itself.
- Waits run one after another, as the steps are written. Meat is thawed before
  its marinade starts.
- A leftover row is skipped, and a sub-plan's recipes are on its own page.

## What is read

Plain statements in the steps, as `planTimes.ts` does. A tip ("make ahead:"),
a choice ("if you have time", "you can"), a habit ("I always chill mine
overnight") and keeping what is made are not waits. Tried on 1,093 real recipes
while it was written: about 160 have a wait, about 200 a thaw.

**Thawing is worked out from the ingredient lines**, since recipes seldom say
it. Raw meat, poultry and fish are always worded "if frozen"; dough and pastry
count when their line says "thawed".

- **Always in the fridge.** A recipe's time on the counter, in water or in the
  microwave is never repeated.
- **The days are the USDA's:** _Kitchen Companion: Your Safe Food Handbook_,
  "approximately 24 hours for every 4 to 5 lbs" in the refrigerator
  ([PDF](https://www.fsis.usda.gov/sites/default/files/media_file/2020-12/Kitchen-Companion.pdf),
  read 2026-12-24). A big cut counts a day for every 4 lb, the careful end. A
  small package counts one day. A turkey with no weight counts four, the chart's
  12 to 16 lb. The page names the source beside every list that uses it.
- A recipe's own time in the fridge is used instead, unless the USDA's for that
  weight is longer.

## Ticks

`plan-started` in the app's stored state, by plan, so the plan page and the
homepage show the same ones. They stay on the device. A tick carries the day it
is eaten, so moving the plan's date starts them afresh.

## Phone alerts: what they would need

Not built. Push notifications belong to epic 69's `69n` and the kitchen timers'
alarm; this would be a fourth kind beside them.

1. **Push set up on the machine.** The keys and a device with notifications on
   (`agent-epic-69.md`, "Roger's steps for push"). Without them nothing is sent.
2. **A kind, `makeahead`,** in `controller/push/kinds.ts`, with its switch in
   Settings › Notifications. Devices already stored have three kinds, so a
   missing one needs a default when it is read (`store.ts`).
3. **A daily clock.** The timer clock doesn't fit: it is asked by a page, holds
   one device's timers and reaches 48 hours. This one runs in the editor, once
   in the evening for tomorrow and once in the morning for today, reads the plans
   then (`readHomePrep`'s work, moved out of the homepage's route), and so never
   holds a stale schedule when a plan changes. It stores the last day it sent, so
   a restart neither repeats nor drops one, and says it late rather than never
   until noon.
4. **The time zone and the hours.** The server's zone is used today; alerts need
   it stated, and a time of day to send at. Both would be settings.
5. **Ticks the server can see.** They are on the device now, so an alert can't
   know that the dough is made. They would move to a small store the editor
   writes, like the shopping list's, or the alert says "start today" regardless.
6. **One machine sends.** The workstation and the mirror each keep their own
   devices, so a phone registered on both would be told twice.
7. **The message:** one a day, not one a dish ("Start today: thaw the turkey, soak
   the beans"), opening the plan, with one `tag` so that it replaces the last.
   It shouldn't use the timers' repeat-until-stopped alarm.
