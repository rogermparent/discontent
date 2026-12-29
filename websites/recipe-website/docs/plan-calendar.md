# A plan in your calendar

`GET /group/<slug>/calendar` answers a dated plan as an `.ics` file, which a
phone or a desktop calendar opens and adds. The button on the plan page isn't
built yet: the page is being changed elsewhere.

- `common/util/planIcs.ts`: the events and the text. Pure; `hasPlanEvents` says
  whether to offer the button at all.
- `editor/src/app/(recipes)/group/[slug]/calendar/route.ts`: the address.
  `?prep=1` adds the days to start its make-ahead work.

## What goes in

- One all-day event for each day the plan has dishes on. A plan of one day is
  called by its name, a day of a longer one by its dishes.
- The day is only ever one the plan states, as "Start this today" reads it
  (`rowDays`, `plan-make-ahead.md`). A plan with none answers 404 in words.
- No hour, no alarm, and the day stays free. "Eat at" lives in the browser, so
  the server doesn't know a time.
- The link in each event is the address the file was asked for on.

## Adding it twice

An event's id is the plan's first slug and how many days after the plan's date
it falls, so a rename or a new date keeps it, and `SEQUENCE` grows with the
clock. A calendar that goes by ids replaces the event. A dish taken off its only
day leaves that day's old event behind: a file can't take one away.

## Left

- The button in `PlanHead.tsx`, a plain `<a>` (a soft navigation can't download
  a file), with a tick for the make-ahead days.
- Trying it on a phone: that Android hands the file straight to the calendar is
  expected, not tested.
- A subscription instead of a file would have to live on the public site, since
  a calendar service can't reach the editor at home, and would only be as new as
  the last Deploy.
