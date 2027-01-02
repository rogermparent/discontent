import { readInSeason } from "../../controller/data/readInSeason";
import { exportRegion } from "../../config/produceRegion";
import type { RegionKey } from "../../util/produceSeasons";
import { InSeasonView } from "./View";

export const inSeasonMetadata = { title: "In season" };

/** `/in-season` for a region; `canChange` shows its owner the way to another. */
export async function inSeasonPage(region: RegionKey, canChange = false) {
  return (
    <InSeasonView
      region={region}
      items={await readInSeason(region)}
      canChange={canChange}
    />
  );
}

/** The public site's: the region its Build was given. */
export const exportInSeasonRoute = () => inSeasonPage(exportRegion());
