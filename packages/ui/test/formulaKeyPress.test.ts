import { describe, expect, it } from 'vitest';
import { applyKey, CARET_KEYS, FORMULA_KEYS, type FormulaKey } from '../src/components/formulaKeyPress.ts';

const key = (label: string): FormulaKey => {
  const found = [...FORMULA_KEYS, ...CARET_KEYS].find((k) => k.label === label);
  if (!found) throw new Error(`no key ${label}`);
  return found;
};

describe('applyKey', () => {
  it('types at the caret', () => {
    expect(applyKey('=SUMA1', 4, 4, key('('))).toEqual({ value: '=SUM(A1', caret: 5 });
  });

  it('replaces a selection with what it types', () => {
    expect(applyKey('=A1+B1', 3, 4, key('*'))).toEqual({ value: '=A1*B1', caret: 4 });
  });

  it('moves the caret one character, and stops at either end', () => {
    expect(applyKey('=A1', 2, 2, key('←')).caret).toBe(1);
    expect(applyKey('=A1', 0, 0, key('←')).caret).toBe(0);
    expect(applyKey('=A1', 3, 3, key('→')).caret).toBe(3);
  });

  it('collapses a selection to the end the arrow points at', () => {
    expect(applyKey('=A1+B1', 1, 3, key('←'))).toEqual({ value: '=A1+B1', caret: 1 });
    expect(applyKey('=A1+B1', 1, 3, key('→'))).toEqual({ value: '=A1+B1', caret: 3 });
  });

  it('gives every key a distinct name for a screen reader', () => {
    const names = [...FORMULA_KEYS, ...CARET_KEYS].map((k) => k.name);
    expect(new Set(names).size).toBe(names.length);
  });
});
