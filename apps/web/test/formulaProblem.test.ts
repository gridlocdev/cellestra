import { CellError, CellValue } from '@cellestra/core';
import { describe, expect, it } from 'vitest';
import { formulaProblem, formulaTrouble } from '../src/app/controller.ts';

describe('formulaProblem', () => {
  it('says in plain words what a formula that can’t be read is missing, and where', () => {
    expect(formulaTrouble('=1+*2')).toEqual({
      message: "A value is missing before '*'. Fix the formula, or cancel the edit.",
      caret: 3,
    });
    expect(formulaTrouble('=SUM(1')?.caret).toBe(6);
    expect(formulaTrouble('=SUM(1')?.message).toContain("A ')' is missing at the end.");
    expect(formulaTrouble('=1)')?.message).toContain("There’s a ')' with no '(' to match it.");
  });

  it('lets through text that is not a formula, and formulas that read', () => {
    for (const text of ['', '=', 'hello', "'=1+", '=SUM(A1:A3)']) expect(formulaTrouble(text)).toBeNull();
  });

  it('gives the reason for #NAME?', () => {
    const value = CellValue.error(CellError.name("Unknown function 'NOPE'."));
    expect(formulaProblem({ formula: 'NOPE(1)', value })).toBe("#NAME?: Unknown function 'NOPE'.");
  });

  it('says nothing for values, working formulas and errors that come from the data', () => {
    expect(formulaProblem(undefined)).toBeNull();
    expect(formulaProblem({ formula: null, value: CellValue.number(1) })).toBeNull();
    expect(formulaProblem({ formula: 'A1+1', value: CellValue.number(2) })).toBeNull();
    expect(
      formulaProblem({ formula: '1/0', value: CellValue.error(CellError.divideByZero('x')) }),
    ).toBeNull();
  });
});
