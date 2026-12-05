import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { TextBoxEditCommands } from '../../src/editing/textBoxEditCommands.ts';
import type { SheetObject, TextBoxObject } from '../../src/model/sheetObject.ts';
import { normalizeTextBox, plainText, textBoxOf, type TextBox } from '../../src/model/textBox.ts';
import { Workbook } from '../../src/model/workbook.ts';
import { readOds, readOdsWithPackage, writeOds } from '../../src/serialization/index.ts';
import { odsWith, readEntry } from './helpers.ts';

/** A file LibreOffice saved with a text frame (Note) and a page-anchored rectangle with text (Box). */
const fixture = new Uint8Array(readFileSync(new URL('./fixtures/libreoffice-objects.ods', import.meta.url)));

const textBox = (objects: readonly SheetObject[], name: string): TextBoxObject => {
  const object = objects.find((o) => o.name === name);
  if (object?.kind !== 'textBox') throw new Error(`${name} is not a text box`);
  return object;
};

/** The element called `name` (a frame or a custom shape) in content.xml. */
const shapeXml = (content: string, name: string): string =>
  new RegExp(`<draw:(frame|custom-shape) [^>]*draw:name="${name}".*?</draw:\\1>`).exec(content)?.[0] ?? '';
/** What is inside an element's start and end tags. */
const inner = (xml: string): string => xml.replace(/^<[^>]*>/, '').replace(/<\/[^>]*>$/, '');

const GEOMETRY =
  '<draw:enhanced-geometry svg:viewBox="0 0 21600 21600" draw:type="rectangle" draw:enhanced-path="M 0 0 L 21600 0 21600 21600 0 21600 0 0 Z N"/>';

/** A rectangle with text as LibreOffice Calc saves one (its Insert ▸ Text Box), anchored to A1. */
const RICH_SHAPE =
  '<draw:custom-shape draw:z-index="0" draw:name="Rich" draw:style-name="gr1" draw:text-style-name="P2" ' +
  'svg:width="2in" svg:height="1in" svg:x="0.1in" svg:y="0.1in">' +
  '<text:p text:style-name="P1">Hello <text:span text:style-name="T1">bold </text:span>' +
  '<text:span text:style-name="T2">both</text:span> two <text:s/>spaces<text:line-break/>next line</text:p>' +
  '<text:p>A <text:a xlink:href="https://example.com"><text:span text:style-name="T3">link</text:span></text:a>' +
  '<text:tab/>tab <text:span text:style-name="T4">font<text:span text:style-name="T5">nested</text:span></text:span></text:p>' +
  '<text:list text:style-name="L1"><text:list-item><text:p>one</text:p></text:list-item>' +
  '<text:list-item><text:p text:style-name="P3">two</text:p></text:list-item></text:list>' +
  '<text:p/>' +
  GEOMETRY +
  '</draw:custom-shape>';

const RICH_STYLES =
  '<style:style style:name="gr1" style:family="graphic" style:parent-style-name="Default"><style:graphic-properties draw:stroke="none" draw:fill="solid" draw:fill-color="#FFEEAA" draw:textarea-vertical-align="middle" fo:min-height="0in" loext:decorative="false"/><style:paragraph-properties style:writing-mode="lr-tb"/></style:style>' +
  '<style:style style:name="P1" style:family="paragraph"><style:paragraph-properties fo:text-align="center"/></style:style>' +
  '<style:style style:name="P2" style:family="paragraph"><loext:graphic-properties draw:fill="solid" draw:fill-color="#ffeeaa"/></style:style>' +
  '<style:style style:name="P3" style:family="paragraph"><style:paragraph-properties fo:text-align="end"/></style:style>' +
  '<style:style style:name="T1" style:family="text"><style:text-properties fo:color="#ff0000" loext:opacity="100%" fo:font-weight="bold"/></style:style>' +
  '<style:style style:name="T2" style:family="text"><style:text-properties fo:color="#ff0000" fo:font-size="14pt" fo:font-style="italic" style:text-underline-style="solid" style:text-underline-width="auto" style:text-underline-color="font-color" fo:font-weight="bold"/></style:style>' +
  '<style:style style:name="T3" style:family="text" style:parent-style-name="Link"><style:text-properties style:text-line-through-style="solid"/></style:style>' +
  '<style:style style:name="T4" style:family="text"><style:text-properties style:font-name="Liberation Sans"/></style:style>' +
  '<style:style style:name="T5" style:family="text"><style:text-properties fo:font-weight="700"/></style:style>' +
  '<text:list-style style:name="L1"><text:list-level-style-bullet text:level="1" text:bullet-char="•"/></text:list-style>';

/** styles.xml with the font face T4 names and the common text style T3's parent. */
const RICH_STYLES_XML = `<?xml version="1.0" encoding="UTF-8"?>
<office:document-styles xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:style="urn:oasis:names:tc:opendocument:xmlns:style:1.0" xmlns:svg="urn:oasis:names:tc:opendocument:xmlns:svg-compatible:1.0" xmlns:fo="urn:oasis:names:tc:opendocument:xmlns:xsl-fo-compatible:1.0" office:version="1.3"><office:font-face-decls><style:font-face style:name="Liberation Sans" svg:font-family="&apos;Liberation Sans&apos;"/></office:font-face-decls><office:styles><style:style style:name="Default" style:family="graphic"/><style:style style:name="Link" style:family="text"><style:text-properties fo:color="#0000ee" style:text-underline-style="solid"/></style:style></office:styles></office:document-styles>`;

function richFile(): Uint8Array {
  return odsWith(
    `<table:table table:name="Sheet1"><table:table-column/><table:table-row><table:table-cell>${RICH_SHAPE}</table:table-cell></table:table-row></table:table>`,
    { automaticStyles: RICH_STYLES, extra: { 'styles.xml': RICH_STYLES_XML } },
  );
}

const run = (text: string, format = {}) => ({ text, format });

describe('text boxes LibreOffice saved', () => {
  it('reads the text frame and the rectangle with text as text boxes', () => {
    const { workbook } = readOdsWithPackage(fixture);
    const objects = workbook.findSheet('Data')!.objects;
    const note = textBox(objects, 'Note');
    expect(plainText(note.box)).toBe('Hello world');
    expect(note.box.paragraphs[0]!.runs).toEqual([run('Hello world')]);
    // Its graphic style sets no fill or border: LibreOffice's default graphic style's show.
    expect(note.box).toMatchObject({ fill: '#729fcf', border: '#3465a4', verticalAlign: 'top' });
    expect(note.source?.local).toBe('frame');
    expect(note.read).toBe(note.box);

    const box = textBox(objects, 'Box');
    expect(plainText(box.box)).toBe('Boxed');
    expect(box.box).toMatchObject({ fill: '#729fcf', border: '#3465a4' });
    expect(box.source?.local).toBe('custom-shape');
  });

  it('writes an unchanged box back as it was read', () => {
    const { workbook, package: pkg } = readOdsWithPackage(fixture);
    const before = readEntry(fixture, 'content.xml');
    const after = readEntry(writeOds(workbook, pkg), 'content.xml');
    for (const name of ['Note', 'Box']) {
      expect(shapeXml(after, name)).not.toBe('');
      expect(inner(shapeXml(after, name))).toBe(inner(shapeXml(before, name)));
    }
    // The graphic style the note names is still there.
    expect(after).toMatch(/<style:style style:name="gr3"/);
  });

  it('reads runs, nested spans, spaces, line breaks, tabs, links and bullets', () => {
    const box = textBox(readOds(richFile()).activeSheet.objects, 'Rich').box;
    const red = '#ff0000';
    expect(box.paragraphs).toEqual([
      {
        align: 'center',
        bullet: false,
        runs: [
          run('Hello '),
          run('bold ', { bold: true, color: red }),
          run('both', { bold: true, italic: true, underline: true, size: 14, color: red }),
          run(' two  spaces\nnext line'),
        ],
      },
      {
        align: 'left',
        bullet: false,
        runs: [
          run('A '),
          run('link', { underline: true, strikethrough: true, color: '#0000ee' }),
          run('\ttab '),
          run('font', { font: 'Liberation Sans' }),
          run('nested', { font: 'Liberation Sans', bold: true }),
        ],
      },
      { align: 'left', bullet: true, runs: [run('one')] },
      { align: 'right', bullet: true, runs: [run('two')] },
      { align: 'left', bullet: false, runs: [run('')] },
    ]);
    expect(box).toMatchObject({ fill: '#ffeeaa', border: 'none', verticalAlign: 'middle' });
  });

  it('writes an unchanged hand-made box back byte for byte', () => {
    const { workbook, package: pkg } = readOdsWithPackage(richFile());
    const content = readEntry(writeOds(workbook, pkg), 'content.xml');
    expect(inner(shapeXml(content, 'Rich'))).toBe(inner(RICH_SHAPE));
    expect(content).not.toContain('CellestraTb');
  });

  it('keeps a frame or shape that is not a text box as a kept object', () => {
    const cell = (xml: string) => `<table:table-cell>${xml}</table:table-cell>`;
    const file = odsWith(
      `<table:table table:name="S"><table:table-column/><table:table-row>${[
        // An ellipse with text.
        '<draw:custom-shape draw:name="Oval" svg:width="1cm" svg:height="1cm"><text:p>o</text:p><draw:enhanced-geometry draw:type="ellipse"/></draw:custom-shape>',
        // A rectangle with no text.
        `<draw:custom-shape draw:name="Plain" svg:width="1cm" svg:height="1cm">${GEOMETRY}</draw:custom-shape>`,
        // A text frame holding a table.
        '<draw:frame draw:name="Table" svg:width="1cm" svg:height="1cm"><draw:text-box><table:table/></draw:text-box></draw:frame>',
      ]
        .map(cell)
        .join('')}</table:table-row></table:table>`,
    );
    const objects = readOds(file).activeSheet.objects;
    expect(objects.map((o) => [o.name, o.kind])).toEqual([
      ['Oval', 'kept'],
      ['Plain', 'kept'],
      ['Table', 'kept'],
    ]);
  });
});

/** A box using everything the model holds. */
function everythingBox(fill: TextBox['fill'], border: TextBox['border']): TextBox {
  return normalizeTextBox({
    paragraphs: [
      {
        align: 'left',
        bullet: false,
        runs: [
          run('  Leading spaces, '),
          run('bold', { bold: true }),
          run(' and '),
          run('every format', {
            bold: true,
            italic: true,
            underline: true,
            strikethrough: true,
            font: 'Liberation Serif',
            size: 18.5,
            color: '#123abc',
          }),
          run('\twith a  tab\nand a line break  '),
        ],
      },
      { align: 'center', bullet: false, runs: [run('centred', { italic: true })] },
      { align: 'right', bullet: true, runs: [run('first bullet')] },
      { align: 'left', bullet: true, runs: [run('second'), run(' bullet', { underline: true })] },
      { align: 'left', bullet: false, runs: [run('', { bold: true, size: 20 })] },
      { align: 'left', bullet: true, runs: [run('a list of its own')] },
    ],
    fill,
    border,
    verticalAlign: 'bottom',
  });
}

describe('text boxes Cellestra saves', () => {
  it('a new box round-trips through write and read to the same model', () => {
    const workbook = Workbook.createNew();
    const sheet = workbook.activeSheet.name;
    const boxes: TextBox[] = [
      everythingBox('theme', 'theme'),
      everythingBox('none', '#00ff00'),
      { ...textBoxOf('middle'), fill: '#fafafa', border: 'none', verticalAlign: 'middle' },
      textBoxOf(''),
    ];
    for (const box of boxes) TextBoxEditCommands.insert(workbook, sheet, { box }).command.apply(workbook);
    const saved = writeOds(workbook);
    const content = readEntry(saved, 'content.xml');
    expect(content).toContain('<draw:text-box>');
    expect(content).toContain('<text:list text:style-name="CellestraTbL');
    expect(content).toContain('cellestra:fill="theme"');

    const again = readOds(saved).activeSheet.objects;
    expect(again.map((o) => o.name)).toEqual(['Text Box 1', 'Text Box 2', 'Text Box 3', 'Text Box 4']);
    again.forEach((o, i) => {
      expect(o.kind).toBe('textBox');
      if (o.kind === 'textBox') expect(o.box).toEqual(boxes[i]);
    });
  });

  it('writes the light theme’s colours for theme paints, the padding and the vertical alignment', () => {
    const workbook = Workbook.createNew();
    TextBoxEditCommands.insert(workbook, workbook.activeSheet.name).command.apply(workbook);
    const content = readEntry(writeOds(workbook), 'content.xml');
    const style = /<style:style style:name="CellestraTbGr\d+".*?<\/style:style>/.exec(content)?.[0] ?? '';
    expect(style).toContain('draw:fill="solid"');
    expect(style).toContain('draw:fill-color="#ffffff"');
    expect(style).toContain('svg:stroke-color="#d9d9d9"');
    expect(style).toContain('svg:stroke-width="0.0264cm"');
    expect(style).toContain('fo:padding-left="0.212cm"');
    expect(style).toContain('draw:textarea-vertical-align="top"');
  });

  it('an edited rectangle with text stays a custom shape with its geometry, and round-trips', () => {
    const { workbook, package: pkg } = readOdsWithPackage(richFile());
    const sheet = workbook.activeSheet.name;
    const next = everythingBox('theme', '#445566');
    TextBoxEditCommands.set(sheet, 'Rich', next).apply(workbook);
    const saved = writeOds(workbook, pkg);
    const xml = shapeXml(readEntry(saved, 'content.xml'), 'Rich');
    expect(xml).toMatch(/^<draw:custom-shape /);
    expect(xml).toMatch(/draw:style-name="CellestraTbGr\d+"/);
    expect(xml).not.toContain('draw:text-style-name');
    expect(xml.endsWith(`${GEOMETRY}</draw:custom-shape>`)).toBe(true);
    expect(textBox(readOds(saved).activeSheet.objects, 'Rich').box).toEqual(next);
  });

  it('saving a reopened file again writes the same styles, not more', () => {
    const workbook = Workbook.createNew();
    TextBoxEditCommands.insert(workbook, workbook.activeSheet.name, {
      box: everythingBox('theme', 'none'),
    }).command.apply(workbook);
    const first = writeOds(workbook);
    const reopened = readOdsWithPackage(first);
    const second = writeOds(reopened.workbook, reopened.package);
    const count = (bytes: Uint8Array) =>
      (readEntry(bytes, 'content.xml').match(/style:name="CellestraTb/g) ?? []).length;
    expect(count(second)).toBe(count(first));
    const box = textBox(readOds(second).activeSheet.objects, 'Text Box 1');
    expect(box.box).toEqual(everythingBox('theme', 'none'));
  });
});

const SOFFICE = [
  '/Applications/LibreOffice.app/Contents/MacOS/soffice',
  '/usr/bin/soffice',
  '/usr/local/bin/soffice',
].find((p) => existsSync(p));

describe('a text box in LibreOffice', () => {
  it.skipIf(!SOFFICE)(
    'opens with its text (headless, a throwaway profile)',
    () => {
      const workbook = Workbook.createNew();
      const sheet = workbook.activeSheet.name;
      TextBoxEditCommands.insert(workbook, sheet, { box: everythingBox('theme', 'theme') }).command.apply(
        workbook,
      );
      TextBoxEditCommands.insert(workbook, sheet, {
        box: textBoxOf('Second box'),
        cell: { row: 8, column: 3 },
      }).command.apply(workbook);
      const dir = mkdtempSync(path.join(tmpdir(), 'cellestra-textbox-'));
      try {
        const file = path.join(dir, 'boxes.ods');
        writeFileSync(file, writeOds(workbook));
        const result = spawnSync(
          SOFFICE!,
          [
            '--headless',
            '--norestore',
            '--nologo',
            `-env:UserInstallation=file://${path.join(dir, 'profile')}`,
            '--convert-to',
            'fods',
            '--outdir',
            path.join(dir, 'out'),
            file,
          ],
          { timeout: 180_000, stdio: 'ignore' },
        );
        expect(result.status).toBe(0);
        const fods = readFileSync(path.join(dir, 'out', 'boxes.fods'), 'utf8');
        const texts = [
          ...fods.matchAll(/<draw:(?:frame|custom-shape) [\s\S]*?<\/draw:(?:frame|custom-shape)>/g),
        ]
          .map((m) => m[0].replace(/<text:line-break\/>/g, '\n').replace(/<text:tab\/>/g, '\t'))
          .map((xml) => xml.replace(/<text:s text:c="(\d+)"\/>/g, (_, n: string) => ' '.repeat(Number(n))))
          .map((xml) => xml.replace(/<text:s\/>/g, ' ').replace(/<[^>]+>/g, ''))
          .join('|');
        for (const words of [
          'Leading spaces, bold and every format',
          'with a  tab',
          'centred',
          'first bullet',
          'second bullet',
          'Second box',
        ])
          expect(texts).toContain(words);
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    },
    200_000,
  );
});
