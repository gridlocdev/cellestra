import { useState } from 'preact/hooks';
import { Argb, type ArgbColor, sameTabColor, TAB_COLORS } from '@cellestra/core';
import { Dialog } from '@cellestra/ui';
import type { AppController } from './controller.ts';

interface Choice {
  readonly name: string;
  readonly color: ArgbColor | null;
}

/**
 * Tab Colour… (PRD §8.20): the nine named colours and No Colour as radio buttons, with the sheet's
 * current colour chosen. A colour from a file that isn't one of the nine shows as Current.
 */
export function TabColorDialog({ app, index }: { readonly app: AppController; readonly index: number }) {
  const s = app.session;
  const sheet = s.sheetNames.peek()[index] ?? '';
  const current = s.tabColors.peek()[index] ?? null;
  const offPalette = current !== null && !TAB_COLORS.some((c) => sameTabColor(c.color, current));
  const choices: Choice[] = [
    ...TAB_COLORS,
    ...(offPalette ? [{ name: 'Current', color: current }] : []),
    { name: 'No Colour', color: null },
  ];
  const [picked, setPicked] = useState<ArgbColor | null>(current);
  const close = () => {
    app.dialog.value = null;
    queueMicrotask(() => app.grid.current?.focus());
  };
  const ok = () => {
    s.setTabColor(index, picked);
    close();
  };
  return (
    <Dialog
      title={`Tab Colour: ${sheet}`}
      class="cs-tab-color-dialog"
      onClose={close}
      onSubmit={ok}
      actions={
        <>
          <button type="button" class="cs-btn" onClick={close}>
            Cancel
          </button>
          <button type="submit" class="cs-btn primary">
            OK
          </button>
        </>
      }
    >
      <div class="cs-tab-colors" role="radiogroup" aria-label="Tab colour">
        {choices.map((c) => {
          const checked = sameTabColor(c.color, picked);
          return (
            <label key={c.name} class="cs-tab-color-option">
              <input
                type="radio"
                name="tab-color"
                checked={checked}
                autofocus={checked}
                onChange={() => setPicked(c.color)}
                onDblClick={() => {
                  setPicked(c.color);
                  s.setTabColor(index, c.color);
                  close();
                }}
              />
              <span
                class={c.color === null ? 'cs-tab-swatch cs-tab-swatch-none' : 'cs-tab-swatch'}
                style={c.color === null ? undefined : { background: Argb.toCss(c.color) }}
              />
              {c.name}
            </label>
          );
        })}
      </div>
    </Dialog>
  );
}
