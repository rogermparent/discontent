import { dayKey } from "recipe-website-common/util/holidays";
import { dayInZone } from "recipe-website-common/util/timeZone";
import { readTimeZone } from "@/settings";

/** Today on the cook's calendar (Settings' time zone), `YYYY-MM-DD`. */
export async function cookToday(): Promise<string> {
  return dayKey(dayInZone(Date.now(), await readTimeZone()));
}
