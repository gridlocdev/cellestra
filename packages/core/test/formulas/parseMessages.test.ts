import { describe, expect, it } from 'vitest';
import { Parser } from '../../src/formulas/parsing/parser.ts';

const reason = (formula: string) => {
  const parsed = Parser.tryParse(formula);
  return parsed.ok ? null : parsed.error.reason;
};

describe('parse error messages', () => {
  it('say in plain words what is missing, showing symbols rather than token names', () => {
    expect(reason('1+*2')).toBe("A value is missing before '*'.");
    expect(reason('1+')).toBe('A value is missing at the end.');
    expect(reason('SUM(1')).toBe("A ')' is missing at the end.");
    expect(reason('SUM(1 2')).toBe("A ')' is missing before a number.");
    expect(reason('1)')).toBe("There’s a ')' with no '(' to match it.");
    expect(reason('1 2')).toBe("An operator such as '+' is missing before a number.");
    expect(reason('SUM(A1:')).toBe("A cell reference is missing after ':'.");
    expect(reason('"x')).toBe(`A closing '"' is missing after the text.`);
    expect(reason('1@')).toBe("'@' can’t be used in a formula.");
  });

  it('give the position of the problem', () => {
    const parsed = Parser.tryParse('1+*2');
    expect(parsed.ok ? null : parsed.error.position).toBe(2);
  });
});
