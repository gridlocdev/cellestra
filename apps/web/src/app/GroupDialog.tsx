import { useState } from 'preact/hooks';
import { Argb, type ArgbColor, sameTabColor, SheetGroup, TAB_COLORS } from '@cellestra/core';
import { Dialog } from '@cellestra/ui';
import type { AppController } from './controller.ts';

/** What the dialog does: gather a run of sheets into a new group, or rename and recolour one. */
export type GroupDialogMode =
  | { readonly kind: 'groupSheets'; readonly index: number }
  | { readonly kind: 'editGroup'; readonly name: string };

/**
 * Group Sheets… and Edit Group… (PRD §8.20): a name, one of the nine tab colours or none, and for a
 * new group the run's first and last sheet. OK stays disabled, saying why, while the name is blank,
 * too long or another group's, or a sheet of the run is already in a group.
 */
export function GroupDialog({ app, mode }: { readonly app: AppController; readonly mode: GroupDialogMode }) {
  const s = app.session;
  const names = s.sheetNames.peek();
  const groups = s.sheetGroups.peek();
  const editing =
    mode.kind === 'editGroup' ? groups.find((g) => SheetGroup.sameName(g.name, mode.name)) : undefined;
  const current = editing?.color ?? null;
  const offPalette = current !== null && !TAB_COLORS.some((c) => sameTabColor(c.color, current));
  const choices = [
    ...TAB_COLORS,
    ...(offPalette ? [{ name: 'Current', color: current }] : []),
    { name: 'No Colour', color: null },
  ];
  const start = mode.kind === 'groupSheets' ? mode.index : 0;
  const [name, setName] = useState(editing?.name ?? s.nextGroupName());
  const [color, setColor] = useState<ArgbColor | null>(current);
  const [from, setFrom] = useState(start);
  const [to, setTo] = useState(start);

  const groupAt = (i: number) => groups.find((g) => g.first <= i && i <= g.last);
  const problem = ((): string | null => {
    const trimmed = name.trim();
    const bad = SheetGroup.nameError(trimmed);
    if (bad) return bad;
    const taken = groups.find((g) => SheetGroup.sameName(g.name, trimmed) && g !== editing);
    if (taken) return `A group named '${taken.name}' already exists.`;
    if (mode.kind === 'groupSheets') {
      for (let i = Math.min(from, to); i <= Math.max(from, to); i++) {
        const g = groupAt(i);
        if (g) return `'${names[i]}' is already in group '${g.name}'.`;
      }
    }
    return null;
  })();

  const close = () => {
    app.dialog.value = null;
    queueMicrotask(() => app.grid.current?.focus());
  };
  const ok = () => {
    if (problem) return;
    if (mode.kind === 'groupSheets') s.groupSheets(name, color, from, to);
    else if (editing) s.editGroup(editing.name, name, color);
    close();
  };
  const sheetSelect = (id: string, value: number, set: (i: number) => void) => (
    <select id={id} value={value} onChange={(e) => set(Number((e.target as HTMLSelectElement).value))}>
      {names.map((n, i) => (
        <option key={n} value={i}>
          {n}
          {groupAt(i) ? ` (in ${groupAt(i)!.name})` : ''}
        </option>
      ))}
    </select>
  );
  return (
    <Dialog
      title={mode.kind === 'groupSheets' ? 'Group Sheets' : `Edit Group: ${editing?.name ?? ''}`}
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
            aria-describedby={problem ? 'cs-group-problem' : undefined}
          >
            OK
          </button>
        </>
      }
    >
      <label for="cs-group-name">Name</label>
      <input
        id="cs-group-name"
        type="text"
        value={name}
        autofocus
        maxLength={SheetGroup.maxNameLength + 1}
        onFocus={(e) => (e.target as HTMLInputElement).select()}
        onInput={(e) => setName((e.target as HTMLInputElement).value)}
      />
      {mode.kind === 'groupSheets' && (
        <div class="cs-group-run">
          <div>
            <label for="cs-group-from">From</label>
            {sheetSelect('cs-group-from', from, setFrom)}
          </div>
          <div>
            <label for="cs-group-to">To</label>
            {sheetSelect('cs-group-to', to, setTo)}
          </div>
        </div>
      )}
      <label id="cs-group-color-label">Colour</label>
      <div class="cs-tab-colors" role="radiogroup" aria-labelledby="cs-group-color-label">
        {choices.map((c) => (
          <label key={c.name} class="cs-tab-color-option">
            <input
              type="radio"
              name="group-color"
              checked={sameTabColor(c.color, color)}
              onChange={() => setColor(c.color)}
            />
            <span
              class={c.color === null ? 'cs-tab-swatch cs-tab-swatch-none' : 'cs-tab-swatch'}
              style={c.color === null ? undefined : { background: Argb.toCss(c.color) }}
            />
            {c.name}
          </label>
        ))}
      </div>
      <p id="cs-group-problem" class="cs-group-problem" role="status">
        {problem ?? ''}
      </p>
    </Dialog>
  );
}
