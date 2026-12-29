/** `pnpm --filter portfolio-website-editor mcp`: the tools over stdio. */
import { serve } from "@discontent/content-tools/stdio";
import { portfolioTarget } from "../cli/target";
import { createPortfolioServer } from "./local";

serve("portfolio", () => {
  const target = portfolioTarget();
  return {
    banner: target.contentDirectory,
    create: () => createPortfolioServer(target),
  };
});
