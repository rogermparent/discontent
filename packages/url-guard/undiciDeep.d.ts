/**
 * Types for the two undici files `pinnedDispatcher.ts` imports by path, so
 * that undici's `global.js` never loads (see there). Each file is CommonJS
 * whose `module.exports` is the class that `undici`'s entry re-exports, so
 * the classes keep undici's own types. undici is pinned exactly
 * (`package.json`): these paths are not its public API.
 */
declare module "undici/lib/dispatcher/agent.js" {
  import type { Agent } from "undici";
  const AgentClass: typeof Agent;
  export = AgentClass;
}

declare module "undici/lib/dispatcher/dispatcher1-wrapper.js" {
  import type { Dispatcher1Wrapper } from "undici";
  const Dispatcher1WrapperClass: typeof Dispatcher1Wrapper;
  export = Dispatcher1WrapperClass;
}
