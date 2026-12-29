import {
  inSeasonMetadata,
  inSeasonPage,
} from "recipe-website-common/components/InSeason/routes";
import { isMirror } from "recipe-website-common/config/role";
import { auth } from "@/auth";
import { readRegion } from "@/settings";

/**
 * `/in-season`: the month's produce and the recipes it is for. The region is
 * Settings › Site details', which a mirror only shows.
 */
export default async function EditorInSeasonPage() {
  const [session, region] = await Promise.all([auth(), readRegion()]);
  return inSeasonPage(region, !!session?.user?.email && !isMirror());
}

export const metadata = inSeasonMetadata;
