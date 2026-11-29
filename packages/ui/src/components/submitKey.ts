/**
 * ⌘↵ (Ctrl+Enter off macOS) runs a form's primary button while focus is anywhere in it, textareas and
 * selects included: the submit button through the form (so its checks run as on a click), or else
 * the button marked `primary`. Plain Enter keeps its usual meaning. It never runs a destructive button
 * (`danger`, or marked with `DESTRUCTIVE`): there the key does nothing, so a slip can't delete.
 */
import { isMac } from '../commands/shortcut.ts';

/** Marks a main button that deletes, replaces or discards, so ⌘↵ leaves it alone. */
export const DESTRUCTIVE = { 'data-destructive': '' } as const;

type Key = Pick<
  KeyboardEvent,
  'key' | 'keyCode' | 'isComposing' | 'shiftKey' | 'altKey' | 'ctrlKey' | 'metaKey'
>;

/** Whether a key press is ⌘↵ on macOS or Ctrl+Enter elsewhere, and not part of IME composition. */
export function isSubmitKey(e: Key, mac = isMac): boolean {
  if (e.key !== 'Enter' || e.isComposing || e.keyCode === 229 || e.shiftKey || e.altKey) return false;
  return mac ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey;
}

/**
 * On ⌘↵, presses `root`'s primary button and takes the key, so it types no newline and runs no
 * other shortcut. A disabled button does nothing. False for any other key, or a form with no primary.
 */
export function submitOnKey(root: HTMLElement, e: KeyboardEvent): boolean {
  if (!isSubmitKey(e)) return false;
  const submit = root.querySelector<HTMLButtonElement>('button[type="submit"]');
  const button = submit ?? root.querySelector<HTMLButtonElement>('button.primary');
  if (!button) return false;
  e.preventDefault();
  e.stopPropagation();
  if (button.disabled || button.matches('.danger, [data-destructive]')) return true;
  if (submit && submit.form) submit.form.requestSubmit(submit);
  else button.click();
  return true;
}
