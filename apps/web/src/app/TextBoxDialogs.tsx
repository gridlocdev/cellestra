import { useState } from 'preact/hooks';
import { Argb, TextBoxEdits, type BoxPaint, type VerticalAlign } from '@cellestra/core';
import { Dialog, phone } from '@cellestra/ui';
import type { AppController } from './controller.ts';
import { FILL_COLORS, TEXT_COLORS } from './swatches.ts';
import './textBoxDialogs.css';

type PaintChoice = 'theme' | 'none' | 'color';

const choiceOf = (paint: BoxPaint): PaintChoice => (paint === 'theme' || paint === 'none' ? paint : 'color');

/** A paint picker: the theme's colour, none, or a colour of one's own. */
function PaintField(props: {
  readonly id: string;
  readonly label: string;
  readonly themeLabel: string;
  readonly value: BoxPaint;
  readonly fallback: string;
  readonly onChange: (paint: BoxPaint) => void;
}) {
  const choice = choiceOf(props.value);
  const [color, setColor] = useState(choice === 'color' ? props.value : props.fallback);
  return (
    <div class="cs-tbf-row">
      <label for={props.id}>{props.label}</label>
      <select
        id={props.id}
        value={choice}
        onChange={(e) => {
          const next = (e.currentTarget as HTMLSelectElement).value as PaintChoice;
          props.onChange(next === 'color' ? (color as BoxPaint) : next);
        }}
      >
        <option value="theme">{props.themeLabel}</option>
        <option value="none">None</option>
        <option value="color">Colour</option>
      </select>
      <input
        type="color"
        aria-label={`${props.label} colour`}
        disabled={choice !== 'color'}
        value={color}
        onInput={(e) => {
          const hex = (e.currentTarget as HTMLInputElement).value.toLowerCase();
          setColor(hex);
          props.onChange(hex as BoxPaint);
        }}
      />
    </div>
  );
}

const closeTo = (app: AppController) => () => {
  app.dialog.value = null;
  queueMicrotask(() => app.grid.current?.focus());
};

/**
 * Format Text Box… (PRD §8.22): the box's fill, border and vertical alignment, one undo step on OK.
 * On a phone it docks to the bottom as a sheet, and its button says Done.
 */
export function TextBoxFormatDialog({ app }: { readonly app: AppController }) {
  const target = app.textBoxes.target.peek();
  const box = target?.box;
  const [fill, setFill] = useState<BoxPaint>(box?.fill ?? 'theme');
  const [border, setBorder] = useState<BoxPaint>(box?.border ?? 'theme');
  const [valign, setValign] = useState<VerticalAlign>(box?.verticalAlign ?? 'top');
  const close = closeTo(app);
  if (!target) return null;
  const ok = () => {
    app.textBoxes.change('Format Text Box', (b) =>
      TextBoxEdits.setBoxStyle(b, { fill, border, verticalAlign: valign }),
    );
    close();
  };
  return (
    <Dialog
      title={`Format Text Box: ${target.name}`}
      class="cs-tb-format"
      onClose={close}
      onSubmit={ok}
      actions={
        <>
          <button type="button" class="cs-btn" onClick={close}>
            Cancel
          </button>
          <button type="submit" class="cs-btn primary">
            {phone.value ? 'Done' : 'OK'}
          </button>
        </>
      }
    >
      <PaintField
        id="cs-tbf-fill"
        label="Fill"
        themeLabel="Background"
        value={fill}
        fallback={FILL_COLORS[5]!.toLowerCase()}
        onChange={setFill}
      />
      <PaintField
        id="cs-tbf-border"
        label="Border"
        themeLabel="Theme"
        value={border}
        fallback={TEXT_COLORS[1]!.toLowerCase()}
        onChange={setBorder}
      />
      <div class="cs-tbf-row">
        <label for="cs-tbf-valign">Text sits</label>
        <select
          id="cs-tbf-valign"
          value={valign}
          onChange={(e) => setValign((e.currentTarget as HTMLSelectElement).value as VerticalAlign)}
        >
          <option value="top">At the top</option>
          <option value="middle">In the middle</option>
          <option value="bottom">At the bottom</option>
        </select>
      </div>
    </Dialog>
  );
}

/**
 * Text Color…: the colour of the text, for the cells or for a text box (its selection while it is
 * edited). The swatches are the ribbon's; Automatic is the theme's text colour.
 */
export function TextColorDialog({ app }: { readonly app: AppController }) {
  const close = closeTo(app);
  const current = app.activeStyle.font.color;
  const apply = (hex: string | null) => {
    const color = hex === null ? Argb.black : Argb.fromHex(hex);
    app.style('Text Color', (st) => ({ ...st, font: { ...st.font, color } }));
    close();
  };
  const [custom, setCustom] = useState(Argb.toHex(current).toLowerCase());
  return (
    <Dialog
      title="Text Color"
      class="cs-text-color"
      onClose={close}
      onSubmit={() => apply(custom)}
      actions={
        <>
          <button type="button" class="cs-btn" onClick={close}>
            Cancel
          </button>
          <button type="submit" class="cs-btn primary">
            Use Colour
          </button>
        </>
      }
    >
      <div class="cs-text-colors" role="group" aria-label="Colours">
        <button type="button" class="cs-btn cs-text-color-auto" onClick={() => apply(null)}>
          Automatic
        </button>
        {TEXT_COLORS.map((hex) => (
          <button
            key={hex}
            type="button"
            class={`cs-text-swatch${Argb.toHex(current) === hex ? ' on' : ''}`}
            title={hex}
            aria-label={hex}
            aria-pressed={Argb.toHex(current) === hex}
            style={{ background: hex }}
            onClick={() => apply(hex)}
          />
        ))}
      </div>
      <div class="cs-tbf-row">
        <label for="cs-text-color-custom">Other colour</label>
        <input
          id="cs-text-color-custom"
          type="color"
          value={custom}
          onInput={(e) => setCustom((e.currentTarget as HTMLInputElement).value.toLowerCase())}
        />
      </div>
    </Dialog>
  );
}
