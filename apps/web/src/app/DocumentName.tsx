import { useRef, useState } from 'preact/hooks';
import { saveStateText, splitFileName } from '@cellestra/ui';
import type { AppController } from './controller.ts';

/**
 * The workbook's name where the layout shows it, with its save state muted beside it ("Not saved",
 * "Edited", "Saved 10:42"), so a name is never taken for a save. It is the one place the state shows. Clicking the name, or Rename…, edits it
 * in place (PRD §6.1): Enter or leaving the field renames, Escape keeps the old name.
 */
export function DocumentName({
  app,
  class: cls = '',
}: {
  readonly app: AppController;
  readonly class?: string;
}) {
  const s = app.session;
  const title = s.title.value;
  const state = saveStateText(s.modified.value, s.document.value !== null, s.savedAt.value);
  return (
    <>
      {app.renamingDocument.value ? (
        <NameEditor app={app} class={cls} />
      ) : (
        <button
          type="button"
          class={`cs-doc-name ${cls}`}
          title="Rename"
          aria-label={`${title}: Rename`}
          onMouseDown={(e) => e.preventDefault() /* the editor takes focus, not the button */}
          onClick={() => (app.renamingDocument.value = true)}
        >
          {title}
        </button>
      )}
      <span class="cs-doc-state">{state}</span>
    </>
  );
}

function NameEditor({ app, class: cls }: { readonly app: AppController; readonly class: string }) {
  const [parts] = useState(() => splitFileName(app.session.title.peek()));
  const [value, setValue] = useState(parts.stem);
  const [invalid, setInvalid] = useState(false);
  const input = useRef<HTMLInputElement | null>(null);
  // Set while a rename is running, and once the editor is done, so a blur then doesn't rename again.
  const busy = useRef(false);
  // One stable ref callback: it runs when the field is put in the page, which focuses it and selects
  // the name before the next key, and not again on later renders.
  const [attach] = useState(() => (el: HTMLInputElement | null) => {
    input.current = el;
    el?.focus({ preventScroll: true });
    el?.select();
  });

  const close = () => {
    busy.current = true;
    app.renamingDocument.value = false;
    queueMicrotask(() => {
      const active = document.activeElement;
      if (!active || active === document.body || !active.isConnected) app.grid.current?.focus();
    });
  };
  /** `stay`: a refused name keeps the editor open (Enter); leaving the field gives up on it. */
  const commit = async (stay: boolean) => {
    if (busy.current) return;
    busy.current = true;
    const problem = await app.renameDocument(value);
    busy.current = false;
    if (problem === null) return close();
    app.error(problem);
    if (!stay) return close();
    setInvalid(true);
    input.current?.focus({ preventScroll: true });
  };

  return (
    <span class={`cs-doc-rename ${cls}`}>
      <input
        ref={attach}
        value={value}
        size={Math.min(Math.max(value.length + 1, 8), 48)}
        aria-label="Workbook name"
        aria-invalid={invalid}
        spellcheck={false}
        autocomplete="off"
        enterKeyHint="done"
        onInput={(e) => {
          setValue(e.currentTarget.value);
          setInvalid(false);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.isComposing) {
            e.preventDefault();
            void commit(true);
          } else if (e.key === 'Escape') {
            e.preventDefault();
            e.stopPropagation();
            close();
          }
          // The grid's shortcuts don't apply while the name is typed into.
          e.stopPropagation();
        }}
        onBlur={() => void commit(false)}
      />
      {parts.extension && (
        <span class="cs-doc-ext" aria-hidden="true">
          {parts.extension}
        </span>
      )}
    </span>
  );
}
