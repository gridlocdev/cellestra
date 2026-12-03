/**
 * The formula keys (PRD §6.9): characters a formula needs that sit on the second or third page of an
 * on-screen keyboard, and arrows that move the caret, in a strip above the keyboard while a cell is edited.
 */
import { signal } from '@preact/signals';

/** A key in the strip: it types `text`, or moves the caret by `move` characters. */
export interface FormulaKey {
  /** What the key shows. */
  readonly label: string;
  /** What a screen reader says. */
  readonly name: string;
  readonly text?: string;
  readonly move?: -1 | 1;
}

const typed = (text: string, name: string): FormulaKey => ({ label: text, name, text });

/** In order of use: what starts a formula, then ranges and arguments, then operators. */
export const FORMULA_KEYS: readonly FormulaKey[] = [
  typed('=', 'Equals'),
  typed('(', 'Open Bracket'),
  typed(')', 'Close Bracket'),
  typed(':', 'Colon'),
  typed(',', 'Comma'),
  typed('$', 'Dollar'),
  typed('"', 'Quote'),
  typed('+', 'Plus'),
  typed('-', 'Minus'),
  typed('*', 'Times'),
  typed('/', 'Divide'),
  typed('^', 'Power'),
  typed('&', 'Ampersand'),
  typed('%', 'Percent'),
  typed('<', 'Less Than'),
  typed('>', 'Greater Than'),
];

/** The caret keys, kept at the strip's end where a thumb finds them without scrolling. */
export const CARET_KEYS: readonly FormulaKey[] = [
  { label: '←', name: 'Caret Left', move: -1 },
  { label: '→', name: 'Caret Right', move: 1 },
];

/** A field's text and selection after a key: typed text replaces the selection; an arrow collapses it. */
export function applyKey(
  value: string,
  start: number,
  end: number,
  key: FormulaKey,
): { readonly value: string; readonly caret: number } {
  if (key.text !== undefined) {
    return { value: value.slice(0, start) + key.text + value.slice(end), caret: start + key.text.length };
  }
  const move = key.move ?? 0;
  // With a selection, an arrow goes to that end of it, as on a keyboard.
  if (start !== end) return { value, caret: move < 0 ? start : end };
  return { value, caret: Math.max(0, Math.min(value.length, start + move)) };
}

/** True while the formula bar's field has focus; the grid's own editor is tracked by its draft. */
export const formulaFieldFocused = signal(false);

/** Fields the strip types into: the grid's cell editor and the formula bar. */
const FIELDS = '.cs-grid-editor, .cs-formula-input';

/**
 * Presses `key` in the focused cell field. It goes through an input event, so the field's own handler
 * (the draft, autocomplete, pointing at cells for a reference) sees it as typing. Returns false if no cell
 * field has focus.
 */
export function pressKey(key: FormulaKey, active: Element | null = document.activeElement): boolean {
  if (!(active instanceof HTMLTextAreaElement) || !active.matches(FIELDS)) return false;
  const next = applyKey(active.value, active.selectionStart, active.selectionEnd, key);
  if (key.text !== undefined) {
    active.value = next.value;
    active.setSelectionRange(next.caret, next.caret);
    active.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: key.text }));
  } else {
    active.setSelectionRange(next.caret, next.caret);
  }
  return true;
}
