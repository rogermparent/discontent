# The year in the kitchen

`/year/<year>` looks back at one year of the book: recipes by month, the sites
they came from, cuisines and drink names the book had none of before, the
spirits, the holidays and other weeks planned, the longest and quickest dish,
and up to six photos a month. `/year` opens the current year, or through
January the one just over.

- **It can't say what was cooked.** Nothing in the book recorded that in 2026,
  and the page says so. If a cooked log ships, the sentence in
  `components/YearReview/index.tsx` is the one to change.
- **Signed in only, in the editor.** The way in is a line at the foot of
  `/holidays`, the card on the Export page, and ⌘K by name ("year", "looking
  back"). Nothing on the homepage.
- **The public site has no year pages by default.** Export › "Put the year
  pages on the public site" (`shareYearOnExport`, per instance) sets
  `SITE_YEAR_PAGES` for the next Build; then each year has a page and
  `/holidays` links the newest. Turning it off takes effect at the next Build
  and Deploy too.

## Rules

- **A recipe's month** is its `date`'s on the server's own calendar (`TZ`). A
  date that is exactly a day's start in UTC names a day, so it is read in UTC.
  A server on UTC (the Pi's container, unless given `TZ`) puts a recipe added
  in New York after 7 pm on 31 December in January; the workstation doesn't.
- **A holiday's plan** belongs to the year of the holiday it was for
  (`planOccurrenceYear`, as on the homepage): one saved on 2 January is the
  Christmas before's. One made this year for next year's day (New Year's) shows
  here too, with its year.
- **New** means no recipe under the term, its aliases or anything below it in
  any earlier year. A term under another new one is left out.
- **Photos** ask for 256 px and its double, two of the export's five widths,
  so the page adds no files to the public site.

The counting is `common/controller/yearReview.ts` (pure, `test/yearReview.test.ts`);
`tests/year.spec.ts` covers the editor and `export/year.spec.ts` the public
site with the setting off and on.
