/**
 * 66d: ask the browser to keep this site's storage — the saved recipes' offline
 * copies and the shopping lists — instead of clearing it under storage
 * pressure (`navigator.storage.persist()`, as 64c plans for the editor).
 * Asked once per page load, and only once there is something worth keeping;
 * Chrome grants it quietly to an installed app or a site used often, and a
 * refusal changes nothing else.
 */
let asked: Promise<boolean> | undefined;

export function requestPersistentStorage(): Promise<boolean> {
  if (asked) return asked;
  asked = (async () => {
    try {
      const storage = navigator.storage;
      if (!storage?.persist) return false;
      if (await storage.persisted?.()) return true;
      return await storage.persist();
    } catch {
      return false;
    }
  })();
  return asked;
}
