import { readInSeason } from "../../controller/data/readInSeason";
import { exportRegion } from "../../config/produceRegion";
import { dayKey, localDay } from "../../util/holidays";
import {
  COUNTRY_KEY,
  regionOf,
  type RegionKey,
} from "../../util/produceSeasons";
import { PageMain } from "../PageLayout";
import { InSeason } from ".";

export const inSeasonMetadata = { title: "In season" };

/** `/in-season` for a region; `canChange` shows its owner the way to another. */
export async function inSeasonPage(region: RegionKey, canChange = false) {
  const { name, place, chart, sources } = regionOf(region);
  return (
    <PageMain>
      <div className="mx-auto w-full max-w-6xl px-3 pt-8 pb-16 sm:px-4 sm:pt-12">
        <InSeason
          region={{
            name,
            place,
            chart,
            sources,
            whole: region === COUNTRY_KEY,
          }}
          farther={region === COUNTRY_KEY ? [] : regionOf(COUNTRY_KEY).sources}
          items={await readInSeason(region)}
          serverDay={dayKey(localDay(new Date()))}
          canChange={canChange}
        />
      </div>
    </PageMain>
  );
}

/** The public site's: the region its Build was given. */
export const exportInSeasonRoute = () => inSeasonPage(exportRegion());
