import { Suspense } from "react";
import { Drawing } from "recipe-website-common/components/LibraryPages/recipeAndPlan";
import { siteAddress } from "recipe-website-common/config/siteAddress";
import { KeptApp } from "../../kept/KeptApp";

/*
 * The page the service worker answers with, at the address asked for, when
 * there is no signal and this device never opened that page but has the book
 * (`public/sw.js`). One document for all of them, so it says nothing of its
 * own; `data-kept-app` is how the worker tells it from a page of the site's.
 */
export const metadata = {
  title: "Recipes",
  robots: { index: false },
};

export default function KeptPage() {
  return (
    <div data-kept-app className="contents">
      {/* The scale and a menu's kind are read from the address. */}
      <Suspense fallback={<Drawing />}>
        <KeptApp address={siteAddress()} />
      </Suspense>
    </div>
  );
}
