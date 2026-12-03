import { CARET_KEYS, FORMULA_KEYS, pressKey, type FormulaKey } from './formulaKeyPress.ts';

/**
 * The strip of formula keys above the on-screen keyboard while a cell is edited on a touch screen
 * (PRD §6.9). Its keys take no focus, so the field and its keyboard stay up.
 */
export function FormulaKeys() {
  return (
    <div class="cs-formula-keys" role="toolbar" aria-label="Formula Keys">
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
      onPointerDown={(e) => e.preventDefault()}
      onMouseDown={(e) => e.preventDefault()}
      onClick={() => pressKey(spec)}
    >
      {spec.label}
    </button>
  );
}
