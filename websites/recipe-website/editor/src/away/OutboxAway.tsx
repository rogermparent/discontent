"use client";

import { useEffect } from "react";
import {
  PageMain,
  PageSection,
} from "recipe-website-common/components/PageLayout";
import { OutboxView } from "../outbox/OutboxView";

/** `/outbox` with the editor out of reach: `/away` draws it, with no library. */
export function OutboxAway() {
  useEffect(() => {
    document.title = "Done away from home";
  }, []);
  return (
    <PageMain>
      <PageSection grow>
        <OutboxView />
      </PageSection>
    </PageMain>
  );
}
