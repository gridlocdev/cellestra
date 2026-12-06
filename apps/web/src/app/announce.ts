/**
 * What a screen reader says when the active cell moves: its address and what it shows, whether it
 * has a comment, then the selected range when more than one cell is selected.
 * `B7, 42`, `B7, 42, has a comment` or `B7, blank, A1:C9 selected`.
 */
export function cellAnnouncement(
  address: string,
  shown: string,
  range: string | null = null,
  hasComment = false,
): string {
  const parts = [address, shown.trim() === '' ? 'blank' : shown];
  if (hasComment) parts.push('has a comment');
  if (range !== null) parts.push(`${range} selected`);
  return parts.join(', ');
}
