/** What someone typed as a time in a video ("4:12", "1:02:09", "95"), in seconds. */
export function readVideoClock(typed: string): number | undefined {
  const parts = typed.trim().split(":");
  if (parts.length > 3 || !parts.every((part) => /^\d{1,5}$/.test(part))) {
    return undefined;
  }
  const numbers = parts.map(Number);
  if (numbers.slice(1).some((part) => part > 59)) return undefined;
  return numbers.reduce((sum, part) => sum * 60 + part, 0);
}

/** Seconds as a video shows them: "4:12", "1:02:09". */
export function videoClock(seconds: number): string {
  const whole = Math.max(0, Math.floor(seconds));
  const two = (value: number) => String(value).padStart(2, "0");
  const hours = Math.floor(whole / 3600);
  const minutes = Math.floor((whole % 3600) / 60);
  return hours > 0
    ? `${hours}:${two(minutes)}:${two(whole % 60)}`
    : `${minutes}:${two(whole % 60)}`;
}
