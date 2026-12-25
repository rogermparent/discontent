/** `pnpm portfolio <tool> [input]`: the portfolio's tools from a terminal. */
import { main, runTools } from "@discontent/content-tools/cli";
import { portfolioTarget } from "../controller/curation/portfolio";
import { portfolioTools } from "../mcp/registry";

export const run = (argv: string[]) =>
  runTools(argv, {
    command: "pnpm --silent portfolio",
    prefix: "PORTFOLIO",
    tools: (overrides) => portfolioTools(() => portfolioTarget(overrides)),
  });

if (require.main === module) void main(run);
