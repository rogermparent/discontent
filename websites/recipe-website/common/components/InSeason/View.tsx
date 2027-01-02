import { dayKey, localDay } from "../../util/holidays";
import type { SeasonItem } from "../../util/inSeason";
import {
  COUNTRY_KEY,
  regionOf,
  type RegionKey,
} from "../../util/produceSeasons";
import { PageMain } from "../PageLayout";
import { InSeason } from ".";

/** `/in-season`'s page around what was found, on a server or in a browser. */
export function InSeasonView({
  region,
  items,
  canChange,
}: {
  region: RegionKey;
  items: readonly SeasonItem[];
  canChange: boolean;
}) {
  const { name, place, chart, sources } = regionOf(region);
  const whole = region === COUNTRY_KEY;
  return (
    <PageMain>
      <div className="mx-auto w-full max-w-6xl px-3 pt-8 pb-16 sm:px-4 sm:pt-12">
        <InSeason
          region={{ name, place, chart, sources, whole }}
          farther={whole ? [] : regionOf(COUNTRY_KEY).sources}
          items={items}
          serverDay={dayKey(localDay(new Date()))}
          canChange={canChange}
        />
      </div>
    </PageMain>
  );
}
