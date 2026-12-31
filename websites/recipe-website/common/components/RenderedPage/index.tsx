import { PageView } from "@discontent/pages-collection/components/View";
import { Page } from "@discontent/pages-collection/controller/types";
import { ReactNode } from "react";
import {
  PageMain,
  PageSection,
  PageActions,
} from "recipe-website-common/components/PageLayout";

export interface RenderedPageProps {
  page: Page;
  /** Over the page: that it is a draft. */
  notice?: ReactNode;
  actions?: ReactNode;
  /** For its editor: say which citations need putting right. */
  showProblems?: boolean;
}

export default function RenderedPage({
  page,
  notice,
  actions,
  showProblems,
}: RenderedPageProps) {
  return (
    <PageMain>
      <PageSection maxWidth="none" className="py-0" grow>
        {notice}
        <PageView page={page} showProblems={showProblems} />
      </PageSection>
      {actions && <PageActions>{actions}</PageActions>}
    </PageMain>
  );
}
