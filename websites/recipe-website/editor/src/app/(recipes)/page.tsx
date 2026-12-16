import type { ReactNode } from "react";
import { auth } from "@/auth";
import { HomeAsk } from "@/ask/HomeAsk";
import { HomeCuratorAsk } from "@/curator/HomeCuratorAsk";
import { askAvailable } from "recipe-editor/controller/ask/available";
import { curatorHref } from "recipe-editor/controller/agent/handoff";
import { curatorSetup } from "recipe-editor/controller/agent/curator";
import { homepageRoute } from "recipe-website-common/components/Homepage/route";

/** The search field with Ask beside it (48e; 43q's rule: editor only). */
const withAsk = (field: ReactNode) => <HomeAsk>{field}</HomeAsk>;

/**
 * The homepage, as the export has it, plus what is editor only (48e, canvas
 * B's dashed outlines): for a signed-in editor, a holiday's "Start a plan
 * from the menu" and the plan panels' shopping list; with a model set up
 * too — the rule that puts Ask and the curator's hand-off in ⌘K — Ask beside
 * the search field and "Ask the curator" — on a holiday's menu, and since
 * 65f its own field at the top of the page. The root layout reads the same
 * session, so this adds no dynamic rendering.
 *
 * The curator's parts follow `/curator`'s own rule (`curatorSetup`, 65f
 * review): a Claude key beside no local model sets up Ask, not the curator.
 */
export default async function HomePage() {
  const session = await auth();
  const ai = !!session && askAvailable();
  const curator = !!session && !!curatorSetup();
  return homepageRoute({
    showShopping: !!session,
    editor: {
      signedIn: !!session,
      ...(ai ? { ask: withAsk } : {}),
      ...(curator ? { curatorHref, curatorAsk: <HomeCuratorAsk /> } : {}),
    },
  });
}
