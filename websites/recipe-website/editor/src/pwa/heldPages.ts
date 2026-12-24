/**
 * Pages that may hold work nothing has saved (70b): the forms, an import's
 * picks, the curator's typed ask. A page opened from elsewhere waits behind
 * them, never in their place. A form's typing is a draft now (70d), but a
 * picked photo, a running roundup or an open question of a model's is not.
 */
const FORMS =
  /^\/(new-recipe|import|settings|curator|menus\/edit|pages\/edit)(\/|$)|\/(new|edit|copy)\/?$/;

export function mayHoldWork(pathname: string): boolean {
  return FORMS.test(pathname);
}
