import {
  getWorkstationName,
  isMirror,
} from "recipe-website-common/config/role";
import { readSettings } from "@/settings";

/**
 * The editor this one syncs with, as Account & devices names it: a mirror's
 * is its workstation's, a workstation's is its mirrors'.
 */
export async function otherEditorName(): Promise<string> {
  if (isMirror()) return `${getWorkstationName()}'s editor`;
  const mirrors = (await readSettings()).mirrors ?? [];
  return mirrors.length > 0
    ? `${mirrors.join(" and ")}'s editor`
    : "a mirror's editor";
}
