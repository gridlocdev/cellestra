import type { ArgbColor } from './color.ts';

/** One of the colours Tab Colour… offers (PRD §8.20). */
export interface NamedTabColor {
  readonly name: string;
  readonly color: ArgbColor;
}

/**
 * The tab colours, strong enough to read as a thin bar on a light or a dark tab strip. A file may
 * hold any other colour; it is kept as it is.
 */
export const TAB_COLORS: readonly NamedTabColor[] = [
  { name: 'Red', color: 0xffe5484d },
  { name: 'Orange', color: 0xfff76b15 },
  { name: 'Yellow', color: 0xffe2a336 },
  { name: 'Green', color: 0xff30a46c },
  { name: 'Teal', color: 0xff12a594 },
  { name: 'Blue', color: 0xff0090ff },
  { name: 'Purple', color: 0xff8e4ec6 },
  { name: 'Pink', color: 0xffd6409f },
  { name: 'Grey', color: 0xff8b8d98 },
];

/** Whether two tab colours (or none) are the same; alpha is ignored, as the file stores none. */
export function sameTabColor(a: ArgbColor | null, b: ArgbColor | null): boolean {
  if (a === null || b === null) return a === b;
  return (a & 0xffffff) === (b & 0xffffff);
}
