import { plural } from "recipe-website-common/controller/tagBoardPage";
import type { TakenPlan } from "./taken";

/** "3.2 MB", as a phone's own settings count it (in thousands). */
export function sizeLabel(bytes: number): string {
  if (bytes < 1000) return "under 1 KB";
  const units = ["KB", "MB", "GB", "TB"];
  let value = bytes / 1000;
  let unit = 0;
  while (value >= 999.5 && unit < units.length - 1) {
    value /= 1000;
    unit += 1;
  }
  return `${value < 9.95 ? value.toFixed(1).replace(/\.0$/, "") : Math.round(value)} ${units[unit]}`;
}

/** "8:10 AM" today, else "Dec 24, 8:10 AM", in the reader's own way. */
export function asOfLabel(at: number, now: number = Date.now()): string {
  const then = new Date(at);
  const today = then.toDateString() === new Date(now).toDateString();
  return then.toLocaleString(
    undefined,
    today
      ? { timeStyle: "short" }
      : { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" },
  );
}

/** "6 recipes, 5 photos and the list “Cabin weekend”". */
export function holdsLabel(plan: TakenPlan): string {
  const parts = [plural(plan.recipes, "recipe")];
  const photos = plan.done - plan.gone;
  if (photos > 0) parts.push(plural(photos, "photo"));
  if (plan.list) parts.push(`the list “${plan.list.name}”`);
  const last = parts.pop()!;
  return parts.length > 0 ? `${parts.join(", ")} and ${last}` : last;
}

/** What stands in the way of a plan that isn't all here. */
export function whyLabel(plan: TakenPlan): string {
  const photos =
    plan.photos > 0 ? ` ${plan.done} of ${plural(plan.photos, "photo")}.` : "";
  switch (plan.why) {
    case "full":
      return `This device has no room for all of it.${photos}`;
    case "stopped":
      return `It stopped partway.${photos} It goes on when you open the app at home.`;
    default:
      return `The editor stopped answering.${photos} It goes on when you’re home.`;
  }
}
