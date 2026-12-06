/**
 * `date` as LibreOffice writes a comment's `dc:date`: the local wall-clock time, `2026-12-06T13:01:00`, with no
 * zone, so it reads back as the same time here and in LibreOffice (PRD §8.24).
 */
export function localTimestamp(date: Date): string {
  const two = (n: number) => String(n).padStart(2, '0');
  return (
    `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}` +
    `T${two(date.getHours())}:${two(date.getMinutes())}:${two(date.getSeconds())}`
  );
}
