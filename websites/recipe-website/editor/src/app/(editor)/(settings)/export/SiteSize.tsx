import { join } from "node:path";
import { siteSize } from "@discontent/publish/siteSize.mjs";
import { getExportDirectory } from "./availability";

const number = (value: number) => value.toLocaleString("en-US");

/** The last build's size; none while one is being made or replaced. */
function lastBuild() {
  try {
    return siteSize(
      join(/*turbopackIgnore: true*/ getExportDirectory(), "out"),
    );
  } catch {
    return undefined;
  }
}

/**
 * How many files the last finished Build has, against what Cloudflare Pages
 * takes, and about how many more recipes fit. Deploy refuses a site past the
 * limit, so this says so while there is still room.
 */
export function SiteSize() {
  const size = lastBuild();
  if (!size) return null;
  const { files, maxFiles, room, state } = size;
  const counted = `The last build has ${number(files)} files, and Cloudflare Pages takes ${number(maxFiles)}.`;
  const fits =
    room === undefined
      ? ""
      : ` Room for about ${number(room)} more recipe${room === 1 ? "" : "s"}.`;
  if (state === "fine") {
    return (
      <p className="p-2 text-sm" data-testid="site-size">
        {counted}
        {fits}
      </p>
    );
  }
  return (
    <p
      role="status"
      className="m-2 rounded-lg border border-destructive p-3 text-sm"
      data-testid="site-size"
    >
      <strong className="font-semibold text-destructive">
        {state === "over"
          ? "Too many files to deploy."
          : "The site is nearly full."}
      </strong>{" "}
      {counted}
      {state === "over" ? " Deploy will refuse it." : fits}
    </p>
  );
}
