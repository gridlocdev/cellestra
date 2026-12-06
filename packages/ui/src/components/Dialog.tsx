import type { ComponentChildren } from 'preact';
import { useLayoutEffect, useRef } from 'preact/hooks';
import { trapTab } from './focusTrap.ts';
import { submitOnKey } from './submitKey.ts';

/**
 * A modal dialog: Escape and the backdrop close it, Tab cycles inside it, focus moves in on open
 * and goes back to the element that had it on close. ⌘↵ runs its submit button from any field.
 */
export function Dialog(props: {
  readonly title?: string;
  readonly onClose: () => void;
  readonly class?: string;
  readonly children: ComponentChildren;
  readonly actions?: ComponentChildren;
  readonly onSubmit?: () => void;
}) {
  const ref = useRef<HTMLFormElement>(null);
  const box = useRef<HTMLDivElement>(null);
  // Before the next key event: keys typed right after the dialog opens must not reach what is behind it.
  useLayoutEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    // The control marked autofocus wins, then a list's current item, then the first control: a
    // selector list would pick whichever comes first in the page, such as a Don't Save button. On a
    // touch screen only autofocus takes a field, so opening a dialog doesn't throw the on-screen
    // keyboard over it; the dialog itself holds focus instead.
    const form = ref.current;
    const touch = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
    const first =
      form?.querySelector<HTMLElement>('[autofocus]') ??
      form?.querySelector<HTMLElement>('[data-focused]') ??
      (touch ? box.current : form?.querySelector<HTMLElement>('input, select, button'));
    first?.focus();
    // Focus that lands behind the dialog (iOS drops it when its keyboard goes away, or skips a
    // field's autofocus) comes back to it, so keys never edit the sheet under a modal.
    const keep = (e: FocusEvent) => {
      const target = e.target as Element | null;
      if (target?.closest?.('[role="dialog"], [role="menu"], [role="listbox"]')) return;
      box.current?.focus();
    };
    document.addEventListener('focusin', keep, true);
    return () => {
      document.removeEventListener('focusin', keep, true);
      if (previous?.isConnected && previous !== document.body) previous.focus();
    };
  }, []);
  return (
    <div
      class="cs-backdrop"
      onPointerDown={(e) => {
        if (e.target === e.currentTarget) props.onClose();
      }}
    >
      <div
        ref={box}
        class={`cs-dialog ${props.class ?? ''}`}
        role="dialog"
        aria-modal="true"
        aria-label={props.title}
        tabIndex={-1}
        // On the box, not the form: on a touch screen the box itself can hold the focus.
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            e.preventDefault();
            e.stopPropagation();
            props.onClose();
          } else if (ref.current && !submitOnKey(ref.current, e)) {
            trapTab(ref.current, e);
          }
        }}
      >
        <form
          ref={ref}
          style={{ display: 'contents' }}
          onSubmit={(e) => {
            e.preventDefault();
            props.onSubmit?.();
          }}
        >
          {props.title && <h2>{props.title}</h2>}
          <div class="cs-body">{props.children}</div>
          {props.actions && <div class="cs-actions">{props.actions}</div>}
        </form>
      </div>
    </div>
  );
}
