import { Defaults } from '../../defaults.ts';
import { Workbook } from '../../model/workbook.ts';
import { tryParseXml } from '../../xml/index.ts';
import { readContentXml } from './odsContentRead.ts';
import { checkSpreadsheetPackage } from './odsFileKind.ts';
import { OdsPackage } from './odsPackage.ts';
import { OdsPageSetup } from './odsPageSetup.ts';
import { OdsSheetGroups } from './odsSheetGroups.ts';
import { OdsSupportXml } from './odsSupportXml.ts';
import { OdsXmlNames as N } from './odsXmlNames.ts';

/** A workbook read from a `.ods` file, with the package that backs it (for a lossless re-save). */
export interface OdsReadResult {
  readonly workbook: Workbook;
  readonly package: OdsPackage;
}

/**
 * Reads `.ods` bytes into a `Workbook`. The backing `OdsPackage` is returned too so a later save can
 * preserve unmodeled parts and content verbatim (PRD §8.1). Cached cell values load as-is (PRD §8.6).
 */
export const OdsReader = {
  readWithPackage(bytes: Uint8Array): OdsReadResult {
    const pkg = OdsPackage.read(bytes);
    return { workbook: OdsReader.fromPackage(pkg), package: pkg };
  },

  read(bytes: Uint8Array): Workbook {
    return OdsReader.readWithPackage(bytes).workbook;
  },

  /** Throws `OdsUnsupportedFileError` for a password-protected file or another kind of document. */
  fromPackage(pkg: OdsPackage): Workbook {
    checkSpreadsheetPackage(pkg);
    const workbook = new Workbook();

    // content.xml is inflated and read a piece at a time; it is by far the largest part.
    const contentXml = pkg.textChunks(N.contentPart);
    if (contentXml !== null) {
      // styles.xml holds the common cell styles and, in LibreOffice files, many data styles.
      const stylesXml = pkg.getText(N.stylesPart);
      // Whitespace is kept: a data style's `<number:text> </number:text>` is the space in "d mmmm".
      const styles = stylesXml === null ? null : tryParseXml(stylesXml, { preserveWhitespace: true });
      const content = readContentXml(contentXml, workbook, pkg.foreignSpreadsheetChildren, pkg, styles);
      OdsPageSetup.read(workbook, content, styles?.root ?? null);
      OdsSheetGroups.read(workbook, content);
      workbook.settings.locale = OdsSupportXml.documentLocale(styles?.root ?? null);
    }

    // A valid spreadsheet always has at least one sheet.
    if (workbook.sheetCount === 0) workbook.addSheet(Defaults.firstSheetName);

    const settingsXml = pkg.getText(N.settingsPart);
    if (settingsXml !== null) OdsSupportXml.applySettings(settingsXml, workbook);

    return workbook;
  },
} as const;
