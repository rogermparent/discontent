/** `pnpm portfolio <tool> [input]`: the portfolio's tools from a terminal. */
import { main, runTools } from "@discontent/content-tools/cli";
import { localTools } from "../mcp/local";
import { portfolioTarget } from "./target";

export const run = (argv: string[]) =>
  runTools(argv, {
    command: "pnpm --silent portfolio",
    prefix: "PORTFOLIO",
    tools: (overrides) => localTools(() => portfolioTarget(overrides)),
  });

if (require.main === module) void main(run);
