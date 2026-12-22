import { ViewLink } from "./ViewsSpike";

/**
 * 70a item (e2): a server component a server function renders for a view.
 * Its links are `ViewLink`s, client components, so the element comes back
 * with client references in it.
 */
export function SpikeServerView({ name }: { name: string }) {
  return (
    <div data-testid="server-view">
      <h2 className="font-semibold">Server-rendered page {name}</h2>
      <p>Rendered on the server at {new Date().toISOString()}.</p>
      <ul className="flex gap-2">
        {["a", "b", "c", "d"]
          .filter((n) => n !== name)
          .map((n) => (
            <li key={n}>
              <ViewLink route={`/test-shell/${n}`}>Page {n}</ViewLink>
            </li>
          ))}
      </ul>
    </div>
  );
}
