/**
 * The group form's confirm for a former slug (the former-slug redirects): a
 * save whose address a group was once renamed away from is refused, and the
 * form then offers this box. Ticked, the next save takes it — the old
 * links to it open this group instead of the one renamed away from it.
 *
 * A box rather than the recipe form's Overwrite: the group form has no
 * echo-back of what was typed, so the address may need typing again, and the
 * box keeps the confirm next to the message that asks for it.
 */
export function FormerSlugConfirm({
  slug,
  owner,
}: {
  slug?: string;
  owner?: string;
}) {
  if (!slug || !owner) return null;
  return (
    <label className="mt-2 flex items-center gap-2 text-sm max-sm:min-h-11">
      <input
        type="checkbox"
        name="reuseFormerSlug"
        value="1"
        data-testid="reuse-former-slug"
      />
      <span>
        Take &ldquo;{slug}&rdquo; anyway (links to it will open this plan, not
        &ldquo;{owner}&rdquo;)
      </span>
    </label>
  );
}
