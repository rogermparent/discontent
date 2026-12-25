/** `pnpm --filter portfolio-website-editor mcp`: the tools over stdio. */
import { serve } from "@discontent/content-tools/mcp";
import { portfolioTarget } from "../controller/curation/portfolio";
import { createPortfolioServer } from "./registry";

serve("portfolio", () => {
  const target = portfolioTarget();
  return {
    banner: target.contentDirectory,
    create: () => createPortfolioServer(target),
  };
});
