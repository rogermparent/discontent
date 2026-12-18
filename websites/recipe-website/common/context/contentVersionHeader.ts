/**
 * The header each editor `/search/*` document carries its content stamps in
 * (67r). Its own module so the server routes (`editor/controller/
 * contentVersion.ts`) and the browser (`contentFreshness.ts`) share the one
 * name without the server importing client code.
 */
export const CONTENT_VERSION_HEADER = "x-content-version";
