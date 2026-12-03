import { useState } from 'preact/hooks';
import { nextSheetName, SheetName } from '@cellestra/core';
import { Dialog } from '@cellestra/ui';
import type { AppController } from './controller.ts';

/**
 * New Sheet: asks for the new sheet's name first, when **Ask for a name when adding a sheet** is on.
 * It starts on the name the sheet would get anyway; OK stays disabled, saying why, while the name
 * can't be used.
 */
export function NewSheetDialog({
  app,
  group,
}: {
  readonly app: AppController;
  readonly group: string | null;
}) {
  const s = app.session;
  const names = s.sheetNames.peek();
  const [name, setName] = useState(() => nextSheetName(names));
  const trimmed = name.trim();
  const problem =
    SheetName.validationError(trimmed) ??
    (names.some((n) => n.toLowerCase() === trimmed.toLowerCase())
      ? `A worksheet named '${trimmed}' already exists.`
      : null);
  const close = () => {
    app.dialog.value = null;
    queueMicrotask(() => app.grid.current?.focus());
  };
  const ok = () => {
    if (problem) return;
    if (group === null) s.addSheet(trimmed);
    else s.addSheetToGroup(group, trimmed);
    close();
  };
  return (
    <Dialog
      title={group === null ? 'New Sheet' : `New Sheet in ${group}`}
      class="cs-group-dialog"
      onClose={close}
      onSubmit={ok}
      actions={
        <>
          <button type="button" class="cs-btn" onClick={close}>
            Cancel
          </button>
          <button
            type="submit"
            class="cs-btn primary"
            disabled={problem !== null}
            title={problem ?? undefined}
            aria-describedby={problem ? 'cs-new-sheet-problem' : undefined}
          >
            Add
          </button>
        </>
      }
    >
      <label for="cs-new-sheet-name">Name</label>
      <input
        id="cs-new-sheet-name"
        type="text"
        value={name}
        autofocus
        onFocus={(e) => (e.target as HTMLInputElement).select()}
        onInput={(e) => setName((e.target as HTMLInputElement).value)}
      />
      <p id="cs-new-sheet-problem" class="cs-group-problem" role="status">
        {problem ?? ''}
      </p>
    </Dialog>
  );
}
