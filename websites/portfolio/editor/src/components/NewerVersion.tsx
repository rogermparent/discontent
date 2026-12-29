/**
 * Under a save refused because the item changed since its form was opened:
 * what the next Submit does, and the newer version to look at first.
 */
export function NewerVersion({ href }: { href: string }) {
  return (
    <p className="text-sm my-1">
      What you typed is still here. Submit again to save it over the newer
      version, or{" "}
      <a href={href} target="_blank" className="underline">
        look at the newer one first
      </a>
      .
    </p>
  );
}
