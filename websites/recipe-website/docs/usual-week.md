# Your usual week

> **Durable doc**: a line for each weekday's dinner, how it is read, and what a
> plan does with it.

Settings › My days › Your usual week holds a line for each weekday: "tacos",
"fish", "30 minutes or less", "leftovers", "eating out". Every plan of days
follows it unless its ask says otherwise, and says when a night couldn't be
met. A blank day is planned as any other.

## A line

`readUsualNight` (`common/util/usualWeek.ts`) reads it in code, never a model:

| Line                               | What it is                              |
| ---------------------------------- | --------------------------------------- |
| "eating out", "takeout"            | nothing is cooked; the day still counts |
| "leftovers"                        | an earlier dinner again                 |
| "fish", "vegetarian", "soup"       | a kind of dish (`planKinds.ts`)         |
| "tacos", "Thai"                    | words in a recipe's tags or name        |
| "30 minutes or less", "quick" (30) | the recipe's times, or a `quick` tag    |
| "pasta or pizza, 45 min, no nuts"  | a comma asks for all, "or" for either   |

- A recipe fits by its tags or name. Only when none does: a dish of another
  course ("pancakes"), then a dinner whose ingredient lines say it.
- The form says how each line is read and, once saved, how many recipes fit.

## Where it is kept

`usualWeek` in the editor's `settings.json`: on each machine, not in the recipe
repository, and never sent to a mirror. It is a key of its own because My days
refuses a field it doesn't know: an older editor would drop all of My days.

## In a plan

- **Which nights**: the plan's dinners, by weekday, from the days it covers. A
  plan with no dinners, and a holiday's menu, have none.
- **The ask wins** (`readUsualAsk`). "Ignore my usual week" leaves it all out. A
  weekday the ask speaks of ("burgers on Tuesday", "cook on Saturday") is set
  aside. "Eating out Friday" and "leftovers on Thursday" are read as that night
  whether or not a week is saved.
- **The planner** (`DaysInput.usual`): a dish night is planned from its own
  list, whatever those recipes' courses, so a pizza can be Friday's and no
  other night's. A leftovers night eats an earlier dinner even with leftovers
  off elsewhere; fish is never eaten again. A dish named with no day takes a
  free night first. With no usual week the planner's result is unchanged.
- **A day with a meal out** is held only to a target's ceiling, since what is
  eaten out isn't known.
- **A diet in the ask** holds: a night's own recipes are judged too, and a night
  with none left is planned freely and said.
- **Follow-ups** keep the nights (`DaysBasis.usual`). A meal traded, or made
  something else, is no usual night any more.
- **With no model**, the week of dinners picker follows it too: dinners are
  labelled by weekday from tomorrow, and a leftovers night doubles the dinner
  it eats.

The answer and the plan card list each night: met, eaten out, set aside for what
you asked, or not this time and why. The saved plan
never says a night is out: a plan is published with its date, and it would tell
everyone when no one is home. Nor does its name, a note or a label.

## Tests

`test/usualWeek.test.ts` (reading, matching, the planner), and
`test/curatorUsualWeek.test.ts` (a run, its follow-up, the picker, the setting).
Curator case `w10` carries its own week, and every other case runs with none, so
a saved week never changes a score.
