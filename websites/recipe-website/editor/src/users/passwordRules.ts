/**
 * What a password must be, for the editor's Change password (71h) and
 * `scripts/create-user.ts`, which had these rules first. Pure, and relative
 * imports only, like the rest of `src/users`.
 */

/** bcrypt reads no further than this many bytes. */
export const PASSWORD_MAX_BYTES = 72;

/** What is wrong with a new password, one line each; empty when it is fine. */
export function passwordProblems(password: string): string[] {
  const problems: string[] = [];
  if (password.length < 8) {
    problems.push("Password must be at least 8 characters long");
  }
  if (Buffer.byteLength(password, "utf8") > PASSWORD_MAX_BYTES) {
    problems.push(
      `Password must be at most ${PASSWORD_MAX_BYTES} characters long`,
    );
  }
  if (!/[A-Z]/.test(password)) {
    problems.push("Password must contain at least one uppercase letter");
  }
  if (!/[a-z]/.test(password)) {
    problems.push("Password must contain at least one lowercase letter");
  }
  if (!/\d/.test(password)) {
    problems.push("Password must contain at least one number");
  }
  return problems;
}
