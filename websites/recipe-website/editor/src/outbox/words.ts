import {
  listAddText,
  type AwayChange,
  type Share,
} from "recipe-website-common/util/awayChanges";
import { listFromLink } from "recipe-website-common/util/listLink";
import { cookedDayText } from "recipe-website-common/util/cookedEntry";
import { sharedLink, sharedWords } from "../pwa/shareTarget";

/** What was shared, short enough for a row. */
function shareText(share: Share): string {
  const link = sharedLink(share);
  if (!link) return sharedWords(share).split("\n")[0].slice(0, 80);
  const list = listFromLink(link);
  if (list) return `Shopping list “${list.title || "Shopping list"}”`;
  const { hostname, pathname } = new URL(link);
  const path = pathname === "/" ? "" : pathname.replace(/\/$/, "");
  return `${hostname.replace(/^www\./, "")}${path}`;
}

/** A waiting change, as a row names it. */
export function changeText(change: AwayChange): string {
  switch (change.kind) {
    case "list":
      return listAddText(change);
    case "plan":
      return `${change.name} in ${change.groupName}`;
    case "made":
      return `Made ${change.name}, ${cookedDayText(change.date)}`;
    case "share":
      return sharedLink(change) && !listFromLink(sharedLink(change)!)
        ? `Import ${shareText(change)}`
        : shareText(change);
    case "edit":
      return `Edit to ${change.name || "a recipe"}`;
  }
}

/** What a press says when its change is kept. */
export function keptText(change: AwayChange): string {
  switch (change.kind) {
    case "list":
      return `Kept on this device. It goes on ${change.listName} when you’re home.`;
    case "plan":
      return `Kept on this device. It goes in ${change.groupName} when you’re home.`;
    case "made":
      return "Kept on this device. It’s logged when you’re home.";
    case "share":
      return listFromLink(sharedLink(change) ?? "")
        ? "Kept on this device. Pick what you need from it when you’re home."
        : "Kept on this device. It’s imported when you’re home.";
    case "edit":
      return "Kept on this device. It’s saved when you’re home.";
  }
}

export function countText(n: number): string {
  return n === 1 ? "1 change" : `${n} changes`;
}
