import { describe, expect, it } from 'vitest';
import { checkRename, splitFileName } from '../src/platform/fileName.ts';

describe('splitFileName', () => {
  it('splits off the last extension, and leaves a dot file or a bare name whole', () => {
    expect(splitFileName('Budget 2027.ods')).toEqual({ stem: 'Budget 2027', extension: '.ods' });
    expect(splitFileName('v1.2 notes.csv')).toEqual({ stem: 'v1.2 notes', extension: '.csv' });
    expect(splitFileName('Untitled')).toEqual({ stem: 'Untitled', extension: '' });
  });
});

describe('checkRename (PRD §6.1)', () => {
  it('keeps the extension, and drops a typed one that matches', () => {
    expect(checkRename('a.ods', '  Budget ')).toEqual({ kind: 'ok', name: 'Budget.ods' });
    expect(checkRename('a.ods', 'Budget.ODS')).toEqual({ kind: 'ok', name: 'Budget.ods' });
    expect(checkRename('a.csv', 'b.ods')).toEqual({ kind: 'ok', name: 'b.ods.csv' });
  });

  it('does nothing for the same name, but renames a change of case', () => {
    expect(checkRename('a.ods', 'a')).toEqual({ kind: 'same' });
    expect(checkRename('a.ods', 'a.ods')).toEqual({ kind: 'same' });
    expect(checkRename('a.ods', 'A')).toEqual({ kind: 'ok', name: 'A.ods' });
  });

  it('refuses names no file system takes', () => {
    for (const typed of ['', '   ', '.ods', 'a/b', 'a\\b', 'a:b', 'a*b', 'a?', 'a"b', '<a>', 'a|b'])
      expect(checkRename('a.ods', typed).kind).toBe('bad');
    expect(checkRename('a.ods', 'tab\there')).toMatchObject({ kind: 'bad', error: /tabs/ });
    expect(checkRename('a.ods', '.hidden')).toMatchObject({ kind: 'bad', error: /start with a dot/ });
    expect(checkRename('a.ods', 'end.')).toMatchObject({ kind: 'bad', error: /end with a dot/ });
    expect(checkRename('a.ods', 'x'.repeat(260))).toMatchObject({ kind: 'bad', error: /too long/ });
  });
});
