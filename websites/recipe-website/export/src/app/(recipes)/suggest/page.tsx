import {
  PageMain,
  PageSection,
  PageHeading,
} from "recipe-website-common/components/PageLayout";
import { SuggestApp } from "../../../suggest/SuggestApp";

/*
 * 67b (Roger's b02 note): Suggestions without a model, on the read-only
 * export. The page is static and kept with the service worker's shell; the
 * picking runs in the browser over the search documents the worker keeps
 * too, so it works offline.
 */
export const metadata = {
  title: "Suggestions",
};

export default function SuggestPage() {
  return (
    <PageMain>
      <PageSection maxWidth="5xl" grow>
        <PageHeading className="mb-1">Suggestions</PageHeading>
        <p className="mb-6 max-w-prose text-muted-foreground">
          A week of dinners or a few dishes, picked from this book&apos;s tags,
          times and ingredients — on this device, offline too.
        </p>
        <SuggestApp />
      </PageSection>
    </PageMain>
  );
}
