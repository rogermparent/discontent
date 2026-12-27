/**
 * A duration in words, for a name: 1500 → "25 minutes", 5400 → "1 hour 30
 * minutes", 30 → "30 seconds".
 */
export function durationWords(totalSeconds: number): string {
  const seconds = Math.max(0, Math.round(totalSeconds));
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const rest = seconds % 60;
  const words = [
    hours && `${hours} ${hours === 1 ? "hour" : "hours"}`,
    minutes && `${minutes} ${minutes === 1 ? "minute" : "minutes"}`,
    rest && `${rest} ${rest === 1 ? "second" : "seconds"}`,
  ].filter(Boolean);
  return words.length > 0 ? words.join(" ") : "0 seconds";
}

/**
 * A countdown as a timer shows it, rounded up to the next whole second so it
 * reads 0:00 only when it is done: 1500000 → "25:00", 61000 → "1:01", 5400000
 * → "1:30:00".
 */
export function formatCountdown(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  const ss = String(seconds).padStart(2, "0");
  return hours > 0
    ? `${hours}:${String(minutes).padStart(2, "0")}:${ss}`
    : `${minutes}:${ss}`;
}
