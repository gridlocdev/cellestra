import { describe, expect, it } from 'vitest';
import { EditHistory } from '../../src/editing/editHistory.ts';
import { TabColorCommand } from '../../src/editing/tabColorCommand.ts';
import { PageSetups } from '../../src/model/pageSetup.ts';
import { Workbook } from '../../src/model/workbook.ts';
import { OdsWriter } from '../../src/serialization/ods/odsWriter.ts';
import { OdsPackage, OdsXmlNames, readOdsWithPackage } from '../../src/serialization/index.ts';
import { sameTabColor, TAB_COLORS } from '../../src/styling/tabColors.ts';
import { CellValue } from '../../src/values/cellValue.ts';
import { readEntry } from './helpers.ts';

const RED = 0xffe5484d;

function workbook(): Workbook {
  const wb = Workbook.createNew();
  wb.worksheets[0]!.setValue(0, 0, CellValue.number(1));
  wb.addSheet('Two');
  return wb;
}

const NS =
  'xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" ' +
  'xmlns:style="urn:oasis:names:tc:opendocument:xmlns:style:1.0" ' +
  'xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0" ' +
  'xmlns:table="urn:oasis:names:tc:opendocument:xmlns:table:1.0" ' +
  'xmlns:tableooo="http://openoffice.org/2009/table"';

/** A file as LibreOffice writes it: one sheet coloured the ODF 1.3 way, one the older way. */
function libreOfficeFile(): Uint8Array {
  const pkg = new OdsPackage();
  pkg.setText(OdsXmlNames.mimetypePart, OdsXmlNames.mimeType);
  pkg.setText(
    OdsXmlNames.contentPart,
    `<?xml version="1.0" encoding="UTF-8"?><office:document-content ${NS} office:version="1.3">` +
      '<office:automatic-styles>' +
      '<style:style style:name="ta1" style:family="table" style:master-page-name="Default"><style:table-properties table:display="true" table:tab-color="#ff0000"/></style:style>' +
      '<style:style style:name="ta2" style:family="table" style:master-page-name="Default"><style:table-properties table:display="true" tableooo:tab-color="#00aa00"/></style:style>' +
      '<style:style style:name="ta3" style:family="table" style:master-page-name="Default"><style:table-properties table:display="true"/></style:style>' +
      '</office:automatic-styles><office:body><office:spreadsheet>' +
      '<table:table table:name="Red" table:style-name="ta1"><table:table-row><table:table-cell/></table:table-row></table:table>' +
      '<table:table table:name="Green" table:style-name="ta2"><table:table-row><table:table-cell/></table:table-row></table:table>' +
      '<table:table table:name="Plain" table:style-name="ta3"><table:table-row><table:table-cell/></table:table-row></table:table>' +
      '</office:spreadsheet></office:body></office:document-content>',
  );
  return pkg.write();
}

const count = (text: string, needle: string) => text.split(needle).length - 1;

describe('tab colours', () => {
  it('are saved as table:tab-color and read back', () => {
    const wb = workbook();
    wb.worksheets[1]!.tabColor = RED;
    const bytes = OdsWriter.write(wb);
    expect(readEntry(bytes, OdsXmlNames.contentPart)).toContain('table:tab-color="#e5484d"');
    const back = readOdsWithPackage(bytes).workbook;
    expect(back.worksheets[0]!.tabColor).toBeNull();
    expect(back.worksheets[1]!.tabColor).toBe(RED);
  });

  it('reads both of the attributes LibreOffice reads, and sheets without one have none', () => {
    const [red, green, plain] = readOdsWithPackage(libreOfficeFile()).workbook.worksheets;
    expect(red!.tabColor).toBe(0xffff0000);
    expect(green!.tabColor).toBe(0xff00aa00);
    expect(plain!.tabColor).toBeNull();
  });

  it("leaves a file's table styles alone when no colour changed", () => {
    const read = readOdsWithPackage(libreOfficeFile());
    const content = readEntry(OdsWriter.write(read.workbook, read.package), OdsXmlNames.contentPart);
    expect(content).toContain('tableooo:tab-color="#00aa00"');
    expect(content).not.toContain('CellestraTa');
  });

  it('a changed colour gets a copy of the table style, written as LibreOffice writes it', () => {
    const read = readOdsWithPackage(libreOfficeFile());
    read.workbook.findSheet('Green')!.tabColor = RED;
    read.workbook.findSheet('Red')!.tabColor = null;
    const bytes = OdsWriter.write(read.workbook, read.package);
    const content = readEntry(bytes, OdsXmlNames.contentPart);
    // The copies keep the master page the sheet had, so its page settings stay.
    expect(content).toMatch(
      /style:name="CellestraTa\d" style:family="table" style:master-page-name="Default"><style:table-properties table:display="true" table:tab-color="#e5484d"\/>/,
    );
    expect(content).not.toContain('tableooo:tab-color="#e5484d"');
    const back = readOdsWithPackage(bytes).workbook;
    expect(back.findSheet('Green')!.tabColor).toBe(RED);
    expect(back.findSheet('Red')!.tabColor).toBeNull();
    expect(back.findSheet('Plain')!.tabColor).toBeNull();
  });

  it('saving again keeps one table style per coloured sheet', () => {
    const wb = workbook();
    wb.worksheets[0]!.tabColor = RED;
    const first = readOdsWithPackage(OdsWriter.write(wb));
    const second = readOdsWithPackage(OdsWriter.write(first.workbook, first.package));
    const content = readEntry(OdsWriter.write(second.workbook, second.package), OdsXmlNames.contentPart);
    expect(count(content, 'style:name="CellestraTa')).toBe(1);
    expect(second.workbook.worksheets[0]!.tabColor).toBe(RED);
  });

  it('a sheet with a new page and a new colour gets one table style for both', () => {
    const wb = workbook();
    wb.worksheets[0]!.tabColor = RED;
    wb.worksheets[0]!.pageSetup = PageSetups.orient(PageSetups.default, 'landscape');
    const bytes = OdsWriter.write(wb);
    expect(count(readEntry(bytes, OdsXmlNames.contentPart), 'style:name="CellestraTa')).toBe(1);
    const back = readOdsWithPackage(bytes).workbook.worksheets[0]!;
    expect(back.tabColor).toBe(RED);
    expect(back.pageSetup?.orientation).toBe('landscape');
  });

  it('a duplicated sheet keeps its colour', () => {
    const wb = workbook();
    wb.worksheets[1]!.tabColor = RED;
    expect(wb.duplicateSheet(wb.worksheets[1]!).tabColor).toBe(RED);
  });

  it('setting one is undoable', () => {
    const wb = workbook();
    const history = new EditHistory(wb);
    history.execute(new TabColorCommand('Two', RED));
    expect(wb.worksheets[1]!.tabColor).toBe(RED);
    history.execute(new TabColorCommand('Two', null));
    expect(wb.worksheets[1]!.tabColor).toBeNull();
    history.undo();
    expect(wb.worksheets[1]!.tabColor).toBe(RED);
    history.undo();
    expect(wb.worksheets[1]!.tabColor).toBeNull();
    history.redo();
    expect(wb.worksheets[1]!.tabColor).toBe(RED);
  });

  it('the palette has nine distinct named colours', () => {
    expect(TAB_COLORS).toHaveLength(9);
    for (const [i, a] of TAB_COLORS.entries())
      for (const b of TAB_COLORS.slice(i + 1)) expect(sameTabColor(a.color, b.color)).toBe(false);
    expect(sameTabColor(0x00e5484d, RED)).toBe(true);
    expect(sameTabColor(null, null)).toBe(true);
    expect(sameTabColor(RED, null)).toBe(false);
  });
});
