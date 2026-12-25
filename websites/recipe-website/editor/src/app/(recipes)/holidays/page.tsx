import {
  holidaysMetadata,
  holidaysPage,
} from "recipe-website-common/components/HolidaysPage/routes";
import { auth } from "@/auth";

/**
 * `/holidays`, the almanac (42e): the holidays that have recipes, on a ruler
 * of the year ahead, each linking to its menu. Signed in, it ends with the
 * way to the year just had (`/year`).
 */
export default async function EditorHolidaysPage() {
  const session = await auth();
  return holidaysPage(session?.user?.email ? "/year" : undefined);
}

export const metadata = holidaysMetadata;
