import { checkRename, type WorkbookSession } from '@cellestra/ui';
import { renameFailure, type LifecycleHost, type SaveOutcome } from './lifecycleHost.ts';

// What happens to the document's file outside the save chart: a CSV copy, and a new name. Neither
// writes the document's own bytes, so neither moves the chart. The lifecycle runs both in its save
// turn, so they never overlap a save.

/** Export a CSV copy. It isn't the document's file, so the save chart doesn't see it. */
export async function exportCsvCopy(
  host: LifecycleHost,
  session: WorkbookSession,
  name: string,
): Promise<SaveOutcome> {
  try {
    const saved = await host.stores.primary.saveAs(name, session.serialize('csv', name));
    if (!saved) return false;
    host.info(`Exported ${saved.name}`);
    return 'saved';
  } catch (e) {
    host.error(e);
    return false;
  }
}

/**
 * Check a new name for the document (PRD §6.1). Resolves to why it can't be used, to null when there
 * is nothing to do, or to the rename to run in the save turn. The rename keeps the extension. A file
 * the store can rename is renamed in its folder, never over another file, and its unsaved edits stay
 * unsaved. A document with no file, or one the browser can't rename, takes the name for its next
 * save, and the file it came from keeps its own. The run resolves to why it couldn't, or null.
 */
export function prepareRename(
  host: LifecycleHost,
  session: WorkbookSession,
  typed: string,
): string | null | (() => Promise<string | null>) {
  const from = session.title.peek();
  const check = checkRename(from, typed);
  if (check.kind !== 'ok') return check.kind === 'bad' ? check.error : null;
  const { name } = check;
  const generation = session.generation;
  return async () => {
    if (generation !== session.generation) return 'Another workbook was opened, so nothing was renamed.';
    const ref = session.document.peek();
    if (!ref || !host.stores.canRename(ref)) {
      session.renameUntitled(name);
      host.info(renameNotice(ref ? { kind: 'nextSave', name, from } : { kind: 'unsaved', name }));
      return null;
    }
    try {
      const renamed = await host.stores.storeFor(ref).rename(ref, name);
      void host.renamedFile(ref, renamed);
      if (generation !== session.generation) return null;
      session.renamed(renamed);
      host.native()?.watch(renamed.store === 'native' ? renamed.id : null);
      host.info(renameNotice({ kind: 'file', name: renamed.name, unsaved: session.modified.peek() }));
      return null;
    } catch (e) {
      return renameFailure(e, from, name);
    }
  };
}

/** What a rename did, for its notice. */
export type RenameResult =
  /** The file on disk or the NAS has the new name; `unsaved` when the workbook has unsaved changes. */
  | { readonly kind: 'file'; readonly name: string; readonly unsaved: boolean }
  /** A workbook that was never saved: only its name changed. */
  | { readonly kind: 'unsaved'; readonly name: string }
  /** The file `from` couldn't be renamed here, so the name is for the next save. */
  | { readonly kind: 'nextSave'; readonly name: string; readonly from: string };

/**
 * The notice after a rename (PRD §6.1). It says what happened to the file, if anything, and whether
 * the workbook is saved, so a new name is never mistaken for a save.
 */
export function renameNotice(r: RenameResult): string {
  switch (r.kind) {
    case 'file':
      return r.unsaved
        ? `Renamed the file to ${r.name}. Your changes aren't saved yet.`
        : `Renamed the file to ${r.name}`;
    case 'unsaved':
      return `Named the workbook ${r.name}. It isn't saved yet: Save puts it in a file.`;
    case 'nextSave':
      return `Named the workbook ${r.name}. This browser can't rename ${r.from}, so that file stays as it is, and Save makes a new file called ${r.name}.`;
  }
}
