/**
 * Buttons that take the keyboard everywhere (PRD §6.4). Chromium and Firefox focus a button on a click and stop on it
 * with Tab. Safari, and the Mac app, do neither unless the element has a `tabindex`, so every button gets one.
 */
import { options, type VNode } from 'preact';

/** Gives each button Preact draws from now on a `tabindex` of 0, unless it has its own. */
export function focusableButtons(): void {
  const before = options.vnode;
  options.vnode = (vnode: VNode) => {
    if (vnode.type === 'button') (vnode.props as { tabIndex?: number }).tabIndex ??= 0;
    before?.(vnode);
  };
}
