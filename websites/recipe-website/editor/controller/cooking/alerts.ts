/**
 * The other screens' alerts for a timer they share: a screen that is asleep, or
 * whose app is closed, still rings for a timer started on another, and goes
 * quiet when it is stopped there. A screen that is awake says so itself too
 * (`TimerPush`); it is one alert either way (`TimerClock` has one a device and
 * timer).
 */
import { cookHref } from "recipe-website-common/components/CookingNow/cookHref";
import { timerOnPage } from "recipe-website-common/util/kitchenTimers";
import type { SharedTimer } from "recipe-website-common/util/cookingShare";
import { pushEnabled } from "../push/config";
import { readDevices } from "../push/store";
import { timerClock } from "../push/timers";
import type { TimerChange } from "./kitchens";

function place(timer: SharedTimer, dishes: TimerChange["dishes"]) {
  return {
    timer: timerOnPage(timer),
    url: /^\/recipe\/[^/]+$/.test(timer.page ?? "")
      ? cookHref(timer.page!, dishes)
      : (timer.page ?? "/"),
  };
}

export async function moveAlerts(
  user: string,
  changes: readonly TimerChange[],
  now: number = Date.now(),
): Promise<void> {
  if (changes.length === 0 || !pushEnabled()) return;
  const devices = (await readDevices()).filter((each) => each.user === user);
  const clock = timerClock();
  for (const { timer, before, screens, dishes } of changes) {
    for (const { push, keepRinging } of screens) {
      const device = devices.find(({ id }) => id === push);
      if (!device) continue;
      if (timer?.endsAt !== undefined && timer.endsAt > now) {
        await clock.schedule(device, {
          ...place(timer, dishes),
          label: timer.label.slice(0, 120),
          ...(timer.recipe ? { recipe: timer.recipe.slice(0, 200) } : {}),
          run: String(timer.endsAt),
          ...(keepRinging ? { keepRinging } : {}),
          endsAt: timer.endsAt,
        });
      } else if (timer ?? before) {
        const { timer: id, url } = place((timer ?? before)!, dishes);
        await clock.cancel(device.id, id, url);
      }
    }
  }
}
