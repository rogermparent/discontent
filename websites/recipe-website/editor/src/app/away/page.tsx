import { Suspense } from "react";
import { AwayApp } from "@/away/AwayApp";
import { Drawing } from "recipe-website-common/components/LibraryPages/recipeAndPlan";

/*
 * 72a: the page the service worker answers with while the editor is out of
 * reach, at the address asked for: a recipe, a plan, a tag, a list. It is one
 * document for all of them, kept with the worker's shell (`public/sw.js`), so
 * it says nothing of its own; `AwayApp` draws the page in the browser.
 * Dynamic as `/offline` is, for the owner's theme.
 */
export const dynamic = "force-dynamic";

export const metadata = {
  title: "Recipes",
  robots: { index: false },
};

export default function AwayPage() {
  /* The scale and a menu's kind are read from the address. */
  return (
    <Suspense fallback={<Drawing />}>
      <AwayApp />
    </Suspense>
  );
}
