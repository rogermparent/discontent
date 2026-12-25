# What's in season

> **Durable doc**: where `/in-season`'s months come from, which recipes it
> shows, and whose region it is for.

`/in-season` is a page for the month: what is grown in the owner's region now,
what is in season farther away, and what next month brings, each with up to
four of the book's recipes. Any other month is a press away. It is in both
apps; the ways in are a line on `/groups`, one beside the look back at the foot
of `/holidays` (so signed in, or where the years are public), and ⌘K by name.

## The seasons

`common/util/produceSeasons.ts`, a table per region, each read off one
published chart opened on 25 December 2026:

| Region                  | Chart                                                                                                                                                                                                                                                           |
| ----------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| New England (default)   | Massachusetts Department of Agricultural Resources, [Massachusetts-Grown Produce Availability Calendar](https://www.mass.gov/doc/produce-availability-chart/download)                                                                                           |
| Mid-Atlantic            | Penn State Extension, [Harvest Calendar](https://extension.psu.edu/harvest-calendar)                                                                                                                                                                            |
| Southeast               | North Carolina Department of Agriculture & Consumer Services, [Fruit and Vegetable Availability](https://www.ncagr.gov/marketing/produce-availability-chart)                                                                                                    |
| Midwest                 | University of Illinois Extension, [Illinois: What's in Season](https://extension.illinois.edu/sites/default/files/cjmmwhatsinseason.pdf)                                                                                                                        |
| Pacific Northwest       | Washington State Department of Agriculture, [vegetables](https://cms.agr.wa.gov/WSDAKentico/Documents/FSCS/FoodAssistance/WSDA-Seasonality_Vegetables.pdf) and [fruits](https://cms.agr.wa.gov/WSDAKentico/Documents/Pubs/339-SeasonalityChart-FruitsHerbs.pdf) |
| The whole United States | USDA SNAP-Ed Connection, [Seasonal Produce Guide](https://snaped.fna.usda.gov/resources/nutrition-education-materials/seasonal-produce-guide)                                                                                                                   |

- **Nothing is from memory.** A chart that leaves a thing out leaves it out
  here, even where that looks odd: Massachusetts's has tomatoes in September
  and October only.
- **A month counts** when the chart marks more than about ten days of it.
- **The USDA's guide goes by season**, not month. Winter is read as December to
  February, and so on round. It is also "From farther away" for every other
  region: citrus in a New England December.
- **A chart's looser words**: "Melons" is cantaloupe, honeydew and watermelon;
  Illinois's "Berries" is blackberries, blueberries and raspberries; a plain
  "Squash" is summer squash until September and winter squash from September.
- **Left out**: herbs, "greens" with no name, nuts, dry beans, and anything a
  chart lists as frozen.

To add a region, open its state's own chart, add an entry to `REGIONS` with its
source, and a row above.

## The recipes

A recipe is for a thing when one of its lines buys it: the parsed name
(`ingredientNames.ts`), so apple cider is not apples and tomato paste is not
tomatoes.

- Canned, frozen, dried and pickled don't count. Pumpkin does either way.
- A garnish, an optional line and an option not taken don't count.
- Onions, garlic, carrots, celery, citrus, lettuce and the like count only when
  the recipe is named for them (French onion soup, lemon bars).
- Best first: named for it, dishes before drinks, with a photo, newest.
- The match is kept in memory until the recipes or terms change.

## The region

Settings › Site details › Region (`region` in `settings.json`). It is one of the
site settings a mirror is sent, once one is chosen, and the public site gets it
at its next Build (`SITE_PRODUCE_REGION`). With none chosen it is New England.

The month is the browser's, in both apps: the public site is static, and a
month baked in at the build would soon be last month.

`test/inSeason.test.ts` covers the table and the match;
`tests/in-season.spec.ts` the editor and `export/in-season.spec.ts` the public
site.
