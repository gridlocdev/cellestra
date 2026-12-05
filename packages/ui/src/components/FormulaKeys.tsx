import { CARET_KEYS, FORMULA_KEYS, pressKey, type FormulaKey } from './formulaKeyPress.ts';

/**
 * The strip of formula keys above the on-screen keyboard while a cell is edited on a touch screen
 * (PRD §6.9), or `top`, under the formula bar, when the keyboard is split, floating or a hardware one.
 * Its keys take no focus, so the field and its keyboard stay up.
 */
export function FormulaKeys({ top = false }: { readonly top?: boolean }) {
  return (
    <div class={`cs-formula-keys${top ? ' top' : ''}`} role="toolbar" aria-label="Formula Keys">
      <div class="cs-formula-keys-scroll">
        {FORMULA_KEYS.map((key) => (
          <Key key={key.name} spec={key} />
        ))}
      </div>
      <div class="cs-formula-keys-caret">
        {CARET_KEYS.map((key) => (
          <Key key={key.name} spec={key} />
        ))}
      </div>
    </div>
  );
}

function Key({ spec }: { readonly spec: FormulaKey }) {
  return (
    <button
      type="button"
      class="cs-formula-key"
      aria-label={spec.name}
      onMouseDown={(e) => e.preventDefault()}
      onClick={() => pressKey(spec)}
    >
      {spec.label}
    </button>
  );
}
