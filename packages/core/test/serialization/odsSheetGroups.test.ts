import { describe, expect, it } from 'vitest';
import { SheetGroupCommands } from '../../src/editing/sheetGroupCommands.ts';
import { sheetGroupProblem } from '../../src/model/sheetGroup.ts';
import { Workbook } from '../../src/model/workbook.ts';
import { OdsWriter } from '../../src/serialization/ods/odsWriter.ts';
import { OdsPackage, OdsXmlNames, readOdsWithPackage } from '../../src/serialization/index.ts';
import { readEntry } from './helpers.ts';

const TEAL = 0xff12a594;
const RED = 0xffe5484d;

/** Sheets A to E. */
function book(): Workbook {
  const wb = new Workbook();
  for (const n of ['A', 'B', 'C', 'D', 'E']) wb.addSheet(n);
  return wb;
}

const groups = (wb: Workbook): string =>
  wb.worksheets.map((s) => `${s.name}:${s.group?.name ?? '-'}`).join(' ');

const NS =
  'xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" ' +
  'xmlns:style="urn:oasis:names:tc:opendocument:xmlns:style:1.0" ' +
  'xmlns:table="urn:oasis:names:tc:opendocument:xmlns:table:1.0" ' +
  'xmlns:cellestra="urn:cellestra:names:table:1.0"';

/** A file with these `table:table` attribute strings, one sheet each, named S1, S2… */
function file(tables: readonly string[], styles = ''): Uint8Array {
  const pkg = new OdsPackage();
  pkg.setText(OdsXmlNames.mimetypePart, OdsXmlNames.mimeType);
  pkg.setText(
    OdsXmlNames.contentPart,
    `<?xml version="1.0" encoding="UTF-8"?><office:document-content ${NS} office:version="1.3">` +
      `<office:automatic-styles>${styles}</office:automatic-styles><office:body><office:spreadsheet>` +
      tables
        .map(
          (a, i) =>
            `<table:table table:name="S${i + 1}" ${a}><table:table-row><table:table-cell/></table:table-row></table:table>`,
        )
        .join('') +
      '</office:spreadsheet></office:body></office:document-content>',
  );
  return pkg.write();
}

describe('sheet groups in .ods', () => {
  it('save as Cellestra attributes on each table and read back', () => {
    const wb = book();
    SheetGroupCommands.group('Inputs', TEAL, 'B', 'C').apply(wb);
    SheetGroupCommands.group('Plain', null, 'E', 'E').apply(wb);
    wb.findSheet('C')!.tabColor = RED;
    const bytes = OdsWriter.write(wb);
    const content = readEntry(bytes, OdsXmlNames.contentPart);
    /** The start tag of a sheet's `table:table`. */
    const tag = (name: string) =>
      new RegExp(`<table:table [^>]*table:name="${name}"[^>]*>`).exec(content)![0];
    expect(tag('B')).toContain(
      'cellestra:group="Inputs" cellestra:group-color="#12a594" cellestra:group-tinted="true"',
    );
    expect(tag('C')).toContain('cellestra:group="Inputs"');
    expect(tag('C')).not.toMatch(/group-(color|tinted)/);
    expect(tag('E')).toContain('cellestra:group="Plain"');
    expect(tag('E')).not.toMatch(/group-(color|tinted)/);
    expect(tag('A')).not.toContain('cellestra:');

    const back = readOdsWithPackage(bytes).workbook;
    expect(groups(back)).toBe('A:- B:Inputs C:Inputs D:- E:Plain');
    expect(back.worksheets[1]!.group).toBe(back.worksheets[2]!.group);
    expect(back.findSheetGroup('inputs')!.group.color).toBe(TEAL);
    expect(back.findSheet('B')!.tabColor).toBeNull();
    expect(back.findSheet('C')!.tabColor).toBe(RED);
  });

  it("gives LibreOffice the group's colour as the tab colour of its uncoloured sheets", () => {
    const wb = book();
    SheetGroupCommands.group('Inputs', TEAL, 'B', 'C').apply(wb);
    const content = readEntry(OdsWriter.write(wb), OdsXmlNames.contentPart);
    expect(content.split('table:tab-color="#12a594"').length - 1).toBe(2);
  });

  it('saving again rewrites nothing for an unchanged tint', () => {
    const wb = book();
    SheetGroupCommands.group('Inputs', TEAL, 'B', 'C').apply(wb);
    const read = readOdsWithPackage(OdsWriter.write(wb));
    const again = readEntry(OdsWriter.write(read.workbook, read.package), OdsXmlNames.contentPart);
    expect(again.match(/<style:style style:name="CellestraTa\d+"/g)?.length).toBe(2);
    expect(groups(readOdsWithPackage(OdsWriter.write(read.workbook, read.package)).workbook)).toBe(
      'A:- B:Inputs C:Inputs D:- E:-',
    );
  });

  it('a tint LibreOffice saved without the group attributes is an ordinary tab colour', () => {
    const styles =
      '<style:style style:name="ta1" style:family="table"><style:table-properties table:display="true" table:tab-color="#12a594"/></style:style>';
    const wb = readOdsWithPackage(file(['table:style-name="ta1"', ''], styles)).workbook;
    expect(wb.worksheets[0]!.tabColor).toBe(TEAL);
    expect(wb.sheetGroups).toEqual([]);
  });

  it('a tint whose colour changed outside Cellestra stays as the sheet’s own colour', () => {
    const styles =
      '<style:style style:name="ta1" style:family="table"><style:table-properties table:display="true" table:tab-color="#ff0000"/></style:style>';
    const wb = readOdsWithPackage(
      file(
        [
          'table:style-name="ta1" cellestra:group="G" cellestra:group-color="#12a594" cellestra:group-tinted="true"',
        ],
        styles,
      ),
    ).workbook;
    expect(wb.worksheets[0]!.tabColor).toBe(0xffff0000);
    expect(wb.worksheets[0]!.group?.color).toBe(TEAL);
  });

  it('opens a damaged file: split runs are renamed, bad names dropped, and the rules hold', () => {
    const wb = readOdsWithPackage(
      file([
        'cellestra:group="Q1" cellestra:group-color="#12a594"',
        'cellestra:group="q1"',
        '',
        'cellestra:group="Q1"',
        'cellestra:group="  "',
        `cellestra:group="${'x'.repeat(32)}"`,
        'cellestra:group="Q1 (2)" cellestra:group-color="nonsense"',
      ]),
    ).workbook;
    expect(groups(wb)).toBe('S1:Q1 S2:Q1 S3:- S4:Q1 (2) S5:- S6:- S7:Q1 (2) (2)');
    expect(wb.findSheetGroup('Q1')!.group.color).toBe(TEAL);
    expect(wb.findSheetGroup('Q1 (2) (2)')!.group.color).toBeNull();
    expect(sheetGroupProblem(wb)).toBeNull();
  });

  it('an ungrouped sheet loses the attributes it was read with', () => {
    const wb = book();
    SheetGroupCommands.group('Inputs', TEAL, 'B', 'C').apply(wb);
    const read = readOdsWithPackage(OdsWriter.write(wb));
    SheetGroupCommands.ungroup('Inputs').apply(read.workbook);
    const content = readEntry(OdsWriter.write(read.workbook, read.package), OdsXmlNames.contentPart);
    expect(content).not.toContain('cellestra:group');
    expect(content).not.toContain('table:tab-color');
  });
});
