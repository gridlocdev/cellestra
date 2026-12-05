import { useRef } from 'preact/hooks';
import { coarse, phone } from './touch.ts';

/**
 * The layer behind an open menu, sheet or list on a touch screen or a phone (PRD §6.9): a tap on it
 * closes what's open and does nothing else, so a finger tapping away from a menu can't also select a
 * cell or switch a sheet. A finger closes it as it lifts, and the tap's mouse events and click are
 * cancelled, so nothing under it gets the rest of the tap (and iOS, which may hold a tap's click back,
 * never leaves one waiting); a click closes it otherwise. Only a tap that started on it counts: the long
 * press that opened a menu ends on the scrim too. Dimmed on a phone, clear on an iPad. Not drawn for a
 * mouse, which keeps its click-away.
 */
export function Scrim(props: { readonly onClose: () => void; readonly under?: 'menu' | 'list' }) {
  const pressed = useRef(false);
  if (!coarse.value && !phone.value) return null;
  return (
    <div
      class={`cs-scrim${phone.value ? '' : ' cs-scrim-clear'}${props.under === 'list' ? ' cs-scrim-list' : ''}`}
      data-scrim=""
      aria-hidden="true"
      onMouseDown={(e) => e.preventDefault()}
      onPointerDown={(e) => {
        e.stopPropagation();
        pressed.current = true;
      }}
      onTouchEnd={(e) => {
        if (e.cancelable) e.preventDefault();
        if (pressed.current) props.onClose();
        pressed.current = false;
      }}
      onContextMenu={(e) => e.preventDefault()}
      onClick={() => {
        if (pressed.current) props.onClose();
        pressed.current = false;
      }}
    />
  );
}

/** Whether a pointer event landed on a scrim, which closes its layer itself. */
export function onScrim(e: Event): boolean {
  return e.target instanceof Element && e.target.closest('[data-scrim]') !== null;
}
