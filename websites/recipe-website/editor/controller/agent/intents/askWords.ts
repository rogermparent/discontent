/** The ask's words, lowercased, its quotes straightened. */
export function plainAsk(ask: string): string {
  return ask.toLowerCase().replace(/[’‘]/g, "'").replace(/\s+/g, " ").trim();
}
