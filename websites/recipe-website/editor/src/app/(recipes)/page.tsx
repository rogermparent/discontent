import type { ReactNode } from "react";
import { auth } from "@/auth";
import { HomeAsk } from "@/ask/HomeAsk";
import { HomeWaitingLink } from "@/curator/HomeWaitingLink";
import { askAvailable } from "recipe-editor/controller/ask/available";
import { curatorHref } from "recipe-editor/controller/agent/handoff";
import { curatorSetup } from "recipe-editor/controller/agent/curator";
import { curationContextFor } from "recipe-editor/controller/apiContext";
import { readLookBacks } from "recipe-editor/controller/curation/lookBack";
import { homepageRoute } from "recipe-website-common/components/Homepage/route";

/**
 * The homepage, as the export has it, plus what is editor only (48e, canvas
 * B's dashed outlines): for a signed-in editor, a holiday's "Start a plan
 * from the menu" and the plan panels' shopping list; with a model set up
 * too — the rule that puts Ask and the curator's hand-off in ⌘K — Ask beside
 * the search field and "Ask the curator" on a holiday's menu. The root
 * layout reads the same session, so this adds no dynamic rendering.
 *
 * The curator's parts follow `/curator`'s own rule (`curatorSetup`, 65f
 * review): a Claude key beside no local model sets up Ask, not the curator.
 * Since 66a they are Ask's hand-off of a curation ask ("find …", "import
 * …") to `/curator`, as ⌘K's, and "Waiting on you (N)" at the date line's
 * end; 65f's own field above the band went (Roger: "The search ask toggle
 * is enough ui for search bar").
 */
export default async function HomePage() {
  const session = await auth();
  const ai = !!session && askAvailable();
  /* 72b: "How did it go?" and the next plan from it. */
  const email = session?.user?.email;
  const lookBacks = email
    ? await readLookBacks(curationContextFor(email)).catch(() => undefined)
    : undefined;
  const curator = !!session && !!curatorSetup();
  const withAsk = (field: ReactNode) => (
    <HomeAsk curator={curator}>{field}</HomeAsk>
  );
  return homepageRoute({
    showShopping: !!session,
    editor: {
      signedIn: !!session,
      ...(lookBacks ? { lookBacks } : {}),
      ...(ai ? { ask: withAsk } : {}),
      ...(curator ? { curatorHref, waiting: <HomeWaitingLink /> } : {}),
    },
  });
}
