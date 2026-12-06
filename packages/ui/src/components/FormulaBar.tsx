import { useEffect, useRef, useState } from 'preact/hooks';
import { FormulaBarDraft } from './formulaBarDraft.ts';
import { Icon } from './Icon.tsx';
import { formulaFieldFocused } from './formulaKeyPress.ts';
import { insertLineBreak } from './lineBreak.ts';
import { coarse, PLAIN_FIELD } from './touch.ts';

const FIELD_LINE = 18;
const FIELD_PAD = 10;
/** On a touch screen one line comes to 44 px, a finger's height (styles.css matches). */
const TOUCH_LINE = 22;
const TOUCH_PAD = 22;
const MAX_LINES = 8;

/** Name box (address / go to) + the active cell's content. Commits on Enter, reverts on Escape; ⌥↩ adds a line. */
export function FormulaBar(props: {
  readonly address: string;
  readonly content: string;
  /** Identifies the active cell in its sheet and document; typing never carries over to another. */
  readonly target: string;
  /** The bar's text to put in the active cell; `stay` (✓) keeps the cell active instead of moving down. */
  /** False refuses the text (a formula that can't be read): the bar keeps it to fix. */
  readonly onCommit: (text: string, stay?: boolean) => boolean | void;
  readonly onGoTo: (reference: string) => boolean;
  readonly onDone: () => void;
  /** Nothing to show or edit (a chart sheet is active): both fields are blank and disabled. */
  readonly disabled?: boolean;
  /** Objects are selected (PRD §8.21): the contents field is blank and disabled; the Name Box still works. */
  readonly contentDisabled?: boolean;
  /** Filled with the Name Box, so Go To can focus it. */
  readonly nameBoxRef?: { current: HTMLInputElement | null };
  /** The grid's own cell editor is open; ✓ and ✕ then end that edit through `onGridEdit`. */
  readonly gridEditing?: boolean;
  readonly onGridEdit?: (commit: boolean) => void;
  /** A text box is being typed into: on a touch screen ✓ (Done) ends it, as Esc does (PRD §6.9). */
  readonly onTextDone?: (() => void) | null;
}) {
  const draft = useRef<FormulaBarDraft | null>(null);
  draft.current ??= new FormulaBarDraft(props.content);
  const [text, setText] = useState(props.content);
  const [name, setName] = useState(props.address);
  const nameEditing = useRef(false);
  const [focused, setFocused] = useState(false);
  // A multi-line value shows its first line; while it is being edited the field opens downward
  // over the grid to show every line (up to a few, then it scrolls).
  const lines = focused && !props.disabled ? Math.min(MAX_LINES, text.split('\n').length) : 1;

  useEffect(() => {
    draft.current!.sync(props.content, props.target);
    setText(draft.current!.text);
  }, [props.content, props.target]);
  useEffect(() => {
    if (!nameEditing.current) setName(props.address);
  }, [props.address]);

  /** Enter: put the bar's text in the cell; ✓ (`stay`) leaves the same cell active. */
  const accept = (stay: boolean) => {
    if (put(props.onCommit, stay)) props.onDone();
  };
  /** Commits the draft; on a refusal keeps it in the bar and returns false. */
  const put = (onCommit: typeof props.onCommit, stay?: boolean): boolean => {
    const commit = draft.current!.take(props.content);
    setText(draft.current!.text);
    if (commit === null || onCommit(commit, stay) !== false) return true;
    draft.current!.input(commit, props.target);
    setText(commit);
    return false;
  };
  /** Escape: the cell keeps what it had. */
  const cancel = () => {
    draft.current!.reset(props.content);
    setText(props.content);
    props.onDone();
  };
  // A finger has no Enter or Escape key to end an edit: ✕ and ✓ stand in for them (PRD §6.9).
  const editing = coarse.value && !props.disabled && (focused || !!props.gridEditing);
  const end = (commit: boolean) => {
    if (focused) {
      if (commit) accept(true);
      else cancel();
    } else props.onGridEdit?.(commit);
  };

  return (
    <div class="cs-formula-bar">
      <input
        ref={(el) => {
          if (props.nameBoxRef) props.nameBoxRef.current = el;
        }}
        class="cs-name-box cs-focus-inset"
        aria-label="Cell reference"
        {...PLAIN_FIELD}
        disabled={props.disabled}
        value={props.disabled ? '' : name}
        onFocus={(e) => {
          nameEditing.current = true;
          (e.target as HTMLInputElement).select();
        }}
        onBlur={() => {
          nameEditing.current = false;
          setName(props.address);
        }}
        onInput={(e) => setName((e.target as HTMLInputElement).value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            if (props.onGoTo(name.trim())) {
              nameEditing.current = false;
              props.onDone();
            }
          } else if (e.key === 'Escape') {
            nameEditing.current = false;
            setName(props.address);
            props.onDone();
          }
        }}
      />
      {coarse.value && props.onTextDone ? (
        <EditButton label="Done" icon="check" onPress={props.onTextDone} />
      ) : editing ? (
        <>
          <EditButton label="Cancel Edit" icon="x" onPress={() => end(false)} />
          <EditButton label="Enter" icon="check" onPress={() => end(true)} />
        </>
      ) : (
        <span class="cs-fx" aria-hidden="true">
          fx
        </span>
      )}
      <div class="cs-formula-field">
        <textarea
          class={`cs-formula-input cs-focus-inset${lines > 1 ? ' cs-formula-input-open' : ''}`}
          aria-label="Cell contents"
          {...PLAIN_FIELD}
          rows={1}
          disabled={props.disabled || props.contentDisabled}
          value={props.disabled || props.contentDisabled ? '' : text}
          style={{
            height: coarse.value
              ? `${TOUCH_PAD + lines * TOUCH_LINE}px`
              : `${FIELD_PAD + lines * FIELD_LINE}px`,
          }}
          onFocus={() => {
            setFocused(true);
            formulaFieldFocused.value = true;
          }}
          onBlur={() => {
            setFocused(false);
            formulaFieldFocused.value = false;
            put(props.onCommit);
          }}
          onInput={(e) => {
            draft.current!.input((e.target as HTMLTextAreaElement).value, props.target);
            setText(draft.current!.text);
          }}
          onKeyDown={(e) => {
            // Keys that confirm an IME composition belong to the input method.
            if (e.isComposing) return;
            if (e.key === 'Enter' && (e.altKey || e.shiftKey)) {
              // ⌥↩ / ⇧↩ start a new line in the cell, as in the grid's own editor.
              e.preventDefault();
              insertLineBreak(e.currentTarget);
            } else if (e.key === 'Enter') {
              e.preventDefault();
              accept(false);
            } else if (e.key === 'Escape') {
              e.preventDefault();
              cancel();
            }
          }}
        />
      </div>
    </div>
  );
}

/** ✕ or ✓ beside the field. It takes no focus, so the editor and its on-screen keyboard stay put until it acts. */
function EditButton(props: { readonly label: string; readonly icon: string; readonly onPress: () => void }) {
  return (
    <button
      type="button"
      class="cs-edit-button"
      aria-label={props.label}
      title={props.label}
      onMouseDown={(e) => e.preventDefault()}
      onClick={props.onPress}
    >
      <Icon name={props.icon} />
    </button>
  );
}
