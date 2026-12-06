import { describe, expect, it } from 'vitest';
import { ClipboardBlock } from '../../src/editing/clipboardBlock.ts';
import { EditCommands } from '../../src/editing/editCommands.ts';
import { EditHistory } from '../../src/editing/editHistory.ts';
import { PasteBlockCommand } from '../../src/editing/pasteBlockCommand.ts';
import { StructuralEditCommand } from '../../src/editing/structuralEditCommand.ts';
import { CellRange } from '../../src/model/cellRange.ts';
import { Workbook } from '../../src/model/workbook.ts';
import { OdsPackage, OdsXmlNames, readOds, writeOds } from '../../src/serialization/index.ts';
import { CellValue } from '../../src/values/cellValue.ts';
import { readEntry } from '../serialization/helpers.ts';

const DATE = '2026-12-06T12:00:00';

function setup() {
  const workbook = Workbook.createNew();
  return { workbook, sheet: workbook.activeSheet, history: new EditHistory(workbook) };
}

/** A one-cell `.ods` as LibreOffice writes a shown comment, with its box's place and size. */
function libreOfficeFile(): Uint8Array {
  const ns = [
    'xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0"',
    'xmlns:table="urn:oasis:names:tc:opendocument:xmlns:table:1.0"',
    'xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0"',
    'xmlns:svg="urn:oasis:names:tc:opendocument:xmlns:svg-compatible:1.0"',
    'xmlns:draw="urn:oasis:names:tc:opendocument:xmlns:drawing:1.0"',
    'xmlns:dc="http://purl.org/dc/elements/1.1/"',
  ].join(' ');
  const content = `<?xml version="1.0" encoding="UTF-8"?>
<office:document-content ${ns} office:version="1.3"><office:body><office:spreadsheet><table:table table:name="Sheet1"><table:table-row><table:table-cell office:value-type="float" office:value="5"><office:annotation office:display="true" draw:caption-point-x="-0.6cm" svg:width="3cm" svg:height="1cm" svg:x="2cm" svg:y="0cm"><dc:creator>Ann</dc:creator><dc:date>2026-01-02T03:04:05</dc:date><text:p>Check this</text:p><text:p>twice</text:p></office:annotation><text:p>5</text:p></table:table-cell><table:table-cell><office:annotation><text:p>Only a note</text:p></office:annotation></table:table-cell></table:table-row></table:table></office:spreadsheet></office:body></office:document-content>`;
  const pkg = new OdsPackage();
  pkg.setText(OdsXmlNames.mimetypePart, OdsXmlNames.mimeType);
  pkg.setText(OdsXmlNames.contentPart, content);
  return pkg.write();
}

describe('comments (PRD §8.24)', () => {
  it('come in from a LibreOffice file with their lines, author and date', () => {
    const sheet = readOds(libreOfficeFile()).activeSheet;
    expect(sheet.find(0, 0)?.comment).toMatchObject({
      text: 'Check this\ntwice',
      author: 'Ann',
      date: '2026-01-02T03:04:05',
    });
    expect(sheet.getValue(0, 0)).toEqual(CellValue.number(5));
    // A cell with only a comment is kept.
    expect(sheet.find(0, 1)?.comment?.text).toBe('Only a note');
  });

  it('go back out exactly as they came while unchanged, box and show setting included', () => {
    const saved = readEntry(writeOds(readOds(libreOfficeFile())), OdsXmlNames.contentPart);
    expect(saved).toContain('office:display="true"');
    expect(saved).toContain('svg:width="3cm"');
    expect(saved).toMatch(
      /<table:table-cell [^>]*><office:annotation [^>]*>.*Check this.*<\/office:annotation><text:p>5/,
    );
  });

  it('are written fresh once edited, keeping the author and the show setting', () => {
    const { workbook, sheet, history } = (() => {
      const workbook = readOds(libreOfficeFile());
      return { workbook, sheet: workbook.activeSheet, history: new EditHistory(workbook) };
    })();
    history.execute(EditCommands.setComment(sheet.name, 0, 0, 'Checked', DATE));
    expect(sheet.find(0, 0)?.comment).toMatchObject({ text: 'Checked', author: 'Ann', date: DATE });
    const saved = readEntry(writeOds(workbook), OdsXmlNames.contentPart);
    expect(saved).toContain(
      `<office:annotation office:display="true"><dc:creator>Ann</dc:creator><dc:date>${DATE}</dc:date><text:p>Checked</text:p></office:annotation>`,
    );
    expect(readOds(writeOds(workbook)).activeSheet.find(0, 0)?.comment?.text).toBe('Checked');
  });

  it('a new comment has no author, empty text removes it, and each is one undo step', () => {
    const { sheet, history } = setup();
    history.execute(EditCommands.setComment(sheet.name, 1, 1, 'First line\nsecond\n', DATE));
    expect(sheet.find(1, 1)?.comment).toMatchObject({ text: 'First line\nsecond', author: null, date: DATE });
    history.execute(EditCommands.setComment(sheet.name, 1, 1, '  ', DATE));
    expect(sheet.find(1, 1)).toBeUndefined();
    history.undo();
    expect(sheet.find(1, 1)?.comment?.text).toBe('First line\nsecond');
    history.undo();
    expect(sheet.find(1, 1)).toBeUndefined();
  });

  it('Delete Comment removes them from a range; Clear Contents keeps them and Clear All does not', () => {
    const { sheet, history } = setup();
    sheet.setValue(0, 0, CellValue.number(1));
    for (const row of [0, 1, 2])
      history.execute(EditCommands.setComment(sheet.name, row, 0, `note ${row}`, DATE));
    history.execute(EditCommands.clearContents(sheet.name, CellRange.parse('A1')));
    expect(sheet.find(0, 0)?.comment?.text).toBe('note 0');
    history.execute(EditCommands.deleteComments(sheet.name, CellRange.parse('A1:A2')));
    expect(sheet.find(0, 0)).toBeUndefined();
    expect(sheet.find(1, 0)).toBeUndefined();
    expect(sheet.find(2, 0)?.comment?.text).toBe('note 2');
    history.execute(EditCommands.clearAll(sheet.name, CellRange.parse('A3')));
    expect(sheet.find(2, 0)).toBeUndefined();
    history.undo();
    history.undo();
    expect(sheet.find(1, 0)?.comment?.text).toBe('note 1');
  });

  it('move with their cells and go with a full paste, not with a paste of values', () => {
    const { sheet, history } = setup();
    history.execute(EditCommands.setComment(sheet.name, 0, 0, 'moves', DATE));
    history.execute(new StructuralEditCommand(sheet.name, 'row', 'insert', 0, 2));
    expect(sheet.find(2, 0)?.comment?.text).toBe('moves');
    const block = ClipboardBlock.capture(sheet, CellRange.parse('A3'), false);
    history.execute(new PasteBlockCommand(sheet.name, CellRange.parse('C1'), block, 'all'));
    expect(sheet.find(0, 2)?.comment?.text).toBe('moves');
    history.execute(new PasteBlockCommand(sheet.name, CellRange.parse('D1'), block, 'values'));
    expect(sheet.find(0, 3)?.comment ?? null).toBeNull();
  });

  it('inserting rows never pushes a comment off the sheet', () => {
    const { sheet, history } = setup();
    history.execute(EditCommands.setComment(sheet.name, 1048575, 0, 'last row', DATE));
    expect(() => history.execute(new StructuralEditCommand(sheet.name, 'row', 'insert', 0, 1))).toThrow();
  });
});
