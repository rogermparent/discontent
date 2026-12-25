import { Suspense } from "react";
import {
  PageMain,
  PageSection,
} from "recipe-website-common/components/PageLayout";
import { CompareApp } from "../../../compare/CompareApp";

export const metadata = {
  title: "Compare recipes",
  robots: { index: false },
};

/** One page for every comparison: the browser reads the link's recipes. */
export default function Compare() {
  return (
    <PageMain>
      <PageSection maxWidth="none" grow className="mx-auto max-w-6xl pb-12">
        <Suspense>
          <CompareApp />
        </Suspense>
      </PageSection>
    </PageMain>
  );
}
