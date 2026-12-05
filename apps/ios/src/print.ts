/**
 * Print and Export PDF on iOS (PRD §6.10), over the app's own Swift plugin (ios/App/App/CellestraPrintPlugin.swift):
 * iOS's print sheet, and a PDF the Files picker saves where the user chooses. A web view's `window.print()` does
 * nothing on iOS, so the page can't print the way a browser does.
 */
import { registerPlugin } from '@capacitor/core';
import type { CellestraNative, PrintPaper } from '@cellestra/ui';

interface Plugin {
  print(o: PrintJob): Promise<{ done: boolean }>;
  exportPdf(o: PrintJob): Promise<{ name?: string }>;
}

/** What the plugin lays out: the document, its paper and margins in mm, and the name of the job or file. */
export interface PrintJob {
  readonly html: string;
  readonly name: string;
  readonly width: number;
  readonly height: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
  readonly left: number;
}

/** A print job for `html` on `paper`; A4 with no margins of its own when the page didn't say. */
export function printJob(html: string, name: string, paper?: PrintPaper): PrintJob {
  const m = paper?.margins ?? { top: 0, right: 0, bottom: 0, left: 0 };
  return { html, name, width: paper?.width ?? 210, height: paper?.height ?? 297, ...m };
}

/** The title the print document carries, for the print job's name. */
function titleOf(html: string): string {
  return /<title>([^<]*)<\/title>/.exec(html)?.[1] ?? 'Cellestra';
}

export function pluginPrinter(): Required<Pick<CellestraNative, 'print' | 'exportPdf'>> {
  const p = registerPlugin<Plugin>('CellestraPrint');
  return {
    print: async (html, paper) => (await p.print(printJob(html, titleOf(html), paper))).done,
    exportPdf: async (html, name, paper) => (await p.exportPdf(printJob(html, name, paper))).name ?? null,
  };
}
